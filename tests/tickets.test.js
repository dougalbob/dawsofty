import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { x as extractTar } from 'tar';
import { closeDatabaseForTests, getDatabase } from '../src/lib/server/database.js';
import { createBackup } from '../src/lib/server/backup.js';
import { broadcastNotification, listNotificationsForUser } from '../src/lib/server/notifications.js';
import { resolveTicketAttachmentPath } from '../src/lib/server/ticket-attachments.js';
import { isOpenTicketStatus, isR2RReleaseGroup } from '../src/lib/tickets.js';
import { GET as getCatalog } from '../src/routes/api/catalog/+server.js';
import { GET as listMyTickets, POST as createTicketRoute } from '../src/routes/api/tickets/+server.js';
import { GET as getTicketRoute, PUT as updateTicketRoute } from '../src/routes/api/tickets/[id]/+server.js';
import { POST as uploadAttachmentRoute } from '../src/routes/api/tickets/[id]/attachments/+server.js';
import {
  DELETE as deleteAttachmentRoute,
  GET as getAttachmentRoute
} from '../src/routes/api/tickets/[id]/attachments/[attachmentId]/+server.js';
import { GET as adminListTicketsRoute } from '../src/routes/api/admin/tickets/+server.js';
import { PUT as adminUpdateTicketRoute } from '../src/routes/api/admin/tickets/[id]/+server.js';
import { GET as getNotificationsRoute } from '../src/routes/api/notifications/+server.js';
import { POST as markReadRoute } from '../src/routes/api/notifications/read/+server.js';

const origin = 'https://catalog.example.test';
const adminLocals = { access: { configured: true, authenticated: true, role: 'admin', email: 'admin@example.test' } };
const userALocals = { access: { configured: true, authenticated: true, role: 'user', email: 'alice@example.test' } };
const userBLocals = { access: { configured: true, authenticated: true, role: 'user', email: 'bob@example.test' } };
const anonLocals = { access: { configured: true, authenticated: false, role: null, email: null } };
const unconfiguredLocals = { access: { configured: false, authenticated: false, role: null, email: null } };

const validJpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

function jsonRequest(url, method, body, requestOrigin = origin) {
  const headers = { 'Content-Type': 'application/json' };
  if (requestOrigin) headers.Origin = requestOrigin;
  return new Request(url, { method, headers, body: JSON.stringify(body) });
}

async function withEnvironment(fn) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-tickets-test-'));
  const previous = {
    data: process.env.SOUNDVAULT_DATA_DIR,
    db: process.env.SOUNDVAULT_DB_PATH,
    backup: process.env.SOUNDVAULT_BACKUP_DIR,
    admins: process.env.SOUNDVAULT_ADMIN_EMAILS,
    users: process.env.SOUNDVAULT_USER_EMAILS
  };
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  process.env.SOUNDVAULT_BACKUP_DIR = path.join(directory, 'backups');
  process.env.SOUNDVAULT_ADMIN_EMAILS = 'admin@example.test';
  process.env.SOUNDVAULT_USER_EMAILS = 'alice@example.test, bob@example.test';
  try {
    await fn(directory);
  } finally {
    closeDatabaseForTests();
    for (const [key, value] of [
      ['SOUNDVAULT_DATA_DIR', previous.data],
      ['SOUNDVAULT_DB_PATH', previous.db],
      ['SOUNDVAULT_BACKUP_DIR', previous.backup],
      ['SOUNDVAULT_ADMIN_EMAILS', previous.admins],
      ['SOUNDVAULT_USER_EMAILS', previous.users]
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
}

function seedProducts(db) {
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO release_groups (id, name, created_at, updated_at) VALUES ('rg-r2r', 'R2R', ?, ?)`).run(now, now);
  db.prepare(`
    INSERT INTO products (id, relative_path, name, release_group_id, release_group_name, active, created_at, updated_at)
    VALUES ('p-r2r', 'Mix Plugins/Scaler 3', 'Scaler 3', 'rg-r2r', 'R2R', 1, ?, ?)
  `).run(now, now);
  db.prepare(`
    INSERT INTO products (id, relative_path, name, release_group_name, active, created_at, updated_at)
    VALUES ('p-plain', 'Drums/Kit', 'Studio Kit', '', 1, ?, ?)
  `).run(now, now);
}

test('shared ticket helpers detect R2R release group and open statuses', () => {
  assert.equal(isR2RReleaseGroup('R2R'), true);
  assert.equal(isR2RReleaseGroup(' r2r '), true);
  assert.equal(isR2RReleaseGroup('V.R'), false);
  assert.equal(isR2RReleaseGroup(''), false);
  assert.equal(isOpenTicketStatus('open'), true);
  assert.equal(isOpenTicketStatus('in_progress'), true);
  assert.equal(isOpenTicketStatus('resolved'), false);
  assert.equal(isOpenTicketStatus('closed'), false);
  assert.equal(resolveTicketAttachmentPath('/data', '../secret.jpg'), null);
  assert.equal(resolveTicketAttachmentPath('/data', 'tickets/abc.jpg'), path.resolve('/data/tickets/abc.jpg'));
});

test('tickets enforce auth, same-origin, OS, conditional R2R answer, and privacy between users', async () => {
  await withEnvironment(async () => {
    seedProducts(getDatabase());

    assert.equal((await listMyTickets({ locals: unconfiguredLocals })).status, 503);
    assert.equal((await listMyTickets({ locals: anonLocals })).status, 401);
    assert.equal((await adminListTicketsRoute({ locals: userALocals, url: new URL(`${origin}/api/admin/tickets`) })).status, 403);
    assert.equal((await createTicketRoute({
      locals: userALocals,
      request: jsonRequest(`${origin}/api/tickets`, 'POST', {
        productId: 'p-plain',
        operatingSystem: 'win',
        description: 'Cross-origin attempt'
      }, 'https://evil.example.test')
    })).status, 403);

    // Invalid OS rejected.
    const badOs = await createTicketRoute({
      locals: userALocals,
      request: jsonRequest(`${origin}/api/tickets`, 'POST', {
        productId: 'p-plain',
        operatingSystem: 'bsd',
        description: 'Does not launch'
      })
    });
    assert.equal(badOs.status, 400);

    // R2R product requires answering the R2R tools question.
    const missingR2r = await createTicketRoute({
      locals: userALocals,
      request: jsonRequest(`${origin}/api/tickets`, 'POST', {
        productId: 'p-r2r',
        operatingSystem: 'win',
        description: 'License check fails'
      })
    });
    assert.equal(missingR2r.status, 400);
    assert.match((await missingR2r.json()).error, /R2R tools/);

    // Valid R2R ticket succeeds and notifies admin.
    const createdRes = await createTicketRoute({
      locals: userALocals,
      request: jsonRequest(`${origin}/api/tickets`, 'POST', {
        productId: 'p-r2r',
        operatingSystem: 'win',
        r2rToolsInstalled: 'no',
        description: 'Plugin fails to validate on startup.'
      })
    });
    assert.equal(createdRes.status, 201);
    const { ticket } = await createdRes.json();
    assert.equal(ticket.ticketNumber, 1);
    assert.equal(ticket.isR2R, true);
    assert.equal(ticket.r2rToolsInstalled, 'no');
    assert.equal(ticket.status, 'open');

    // Duplicate open ticket by same user for same product is blocked.
    const dupRes = await createTicketRoute({
      locals: userALocals,
      request: jsonRequest(`${origin}/api/tickets`, 'POST', {
        productId: 'p-r2r',
        operatingSystem: 'win',
        r2rToolsInstalled: 'yes',
        description: 'Second open ticket'
      })
    });
    assert.equal(dupRes.status, 409);

    // Catalog exposes myTicket privately to Alice only.
    const aliceCatalog = await (await getCatalog({ locals: userALocals })).json();
    const bobCatalog = await (await getCatalog({ locals: userBLocals })).json();
    assert.equal(aliceCatalog.products.find((item) => item.id === 'p-r2r').myTicket?.id, ticket.id);
    assert.equal(bobCatalog.products.find((item) => item.id === 'p-r2r').myTicket, null);

    // Bob cannot view or edit Alice's ticket.
    assert.equal((await getTicketRoute({ locals: userBLocals, params: { id: ticket.id } })).status, 403);
    assert.equal((await updateTicketRoute({
      locals: userBLocals,
      params: { id: ticket.id },
      request: jsonRequest(`${origin}/api/tickets/${ticket.id}`, 'PUT', {
        operatingSystem: 'mac',
        r2rToolsInstalled: 'yes',
        description: 'Tampering'
      })
    })).status, 403);

    // Admin received notification of the new ticket.
    const adminNotes = await (await getNotificationsRoute({ locals: adminLocals })).json();
    assert.equal(adminNotes.unreadCount, 1);
    assert.equal(adminNotes.notifications[0].kind, 'ticket_created');
    assert.equal(adminNotes.notifications[0].ticketId, ticket.id);

    // Alice edits her ticket -> admin receives ticket_updated notification.
    const editRes = await updateTicketRoute({
      locals: userALocals,
      params: { id: ticket.id },
      request: jsonRequest(`${origin}/api/tickets/${ticket.id}`, 'PUT', {
        operatingSystem: 'mac',
        r2rToolsInstalled: 'yes',
        description: 'Installed R2R tools and now crashes on macOS.'
      })
    });
    assert.equal(editRes.status, 200);
    const editedTicket = (await editRes.json()).ticket;
    assert.equal(editedTicket.operatingSystem, 'mac');
    assert.equal(editedTicket.r2rToolsInstalled, 'yes');
    assert.equal((await (await getNotificationsRoute({ locals: adminLocals })).json()).unreadCount, 2);

    // Admin responds and resolves Alice's ticket -> Alice is notified.
    const resolveRes = await adminUpdateTicketRoute({
      locals: adminLocals,
      params: { id: ticket.id },
      request: jsonRequest(`${origin}/api/admin/tickets/${ticket.id}`, 'PUT', {
        status: 'resolved',
        adminResponse: 'Please install the updated AU wrapper and re-scan.'
      })
    });
    assert.equal(resolveRes.status, 200);
    const resolvedTicket = (await resolveRes.json()).ticket;
    assert.equal(resolvedTicket.status, 'resolved');
    assert.ok(resolvedTicket.resolvedAt);

    const aliceNotes = await (await getNotificationsRoute({ locals: userALocals })).json();
    assert.equal(aliceNotes.unreadCount, 1);
    assert.equal(aliceNotes.notifications[0].kind, 'ticket_response');
    assert.match(aliceNotes.notifications[0].title, /Resolved/);
    assert.match(aliceNotes.notifications[0].body, /updated AU wrapper/);

    // Mark notification read.
    const readRes = await markReadRoute({
      locals: userALocals,
      request: jsonRequest(`${origin}/api/notifications/read`, 'POST', { id: aliceNotes.notifications[0].id })
    });
    assert.equal((await readRes.json()).unreadCount, 0);

    // Resolved ticket cannot be edited, and Alice can now raise a new ticket on the same product.
    const lockedEdit = await updateTicketRoute({
      locals: userALocals,
      params: { id: ticket.id },
      request: jsonRequest(`${origin}/api/tickets/${ticket.id}`, 'PUT', {
        operatingSystem: 'mac',
        r2rToolsInstalled: 'yes',
        description: 'Trying to edit resolved ticket'
      })
    });
    assert.equal(lockedEdit.status, 409);

    const reopenCatalog = await (await getCatalog({ locals: userALocals })).json();
    assert.equal(reopenCatalog.products.find((item) => item.id === 'p-r2r').myTicket, null);

    const secondTicketRes = await createTicketRoute({
      locals: userALocals,
      request: jsonRequest(`${origin}/api/tickets`, 'POST', {
        productId: 'p-r2r',
        operatingSystem: 'linux',
        r2rToolsInstalled: 'unsure',
        description: 'New issue under Wine.'
      })
    });
    assert.equal(secondTicketRes.status, 201);
    assert.equal((await secondTicketRes.json()).ticket.ticketNumber, 2);
  });
});

test('admin self-reminder tickets stay in My reminders without self-spam and broadcast notifications remain extensible', async () => {
  await withEnvironment(async () => {
    const db = getDatabase();
    seedProducts(db);

    const createdRes = await createTicketRoute({
      locals: adminLocals,
      request: jsonRequest(`${origin}/api/tickets`, 'POST', {
        productId: 'p-plain',
        operatingSystem: 'win',
        description: 'Check latest installer package next week.'
      })
    });
    assert.equal(createdRes.status, 201);
    const { ticket } = await createdRes.json();

    // Admin does not receive a self-notification for raising a reminder.
    assert.equal((await (await getNotificationsRoute({ locals: adminLocals })).json()).unreadCount, 0);

    // Admin Tickets filter shows it under My reminders, not User tickets.
    const mine = await (await adminListTicketsRoute({
      locals: adminLocals,
      url: new URL(`${origin}/api/admin/tickets?scope=mine&status=active`)
    })).json();
    assert.equal(mine.tickets.length, 1);
    assert.equal(mine.tickets[0].id, ticket.id);
    assert.equal(mine.counts.mineOpenCount, 1);
    assert.equal(mine.counts.userOpenCount, 0);

    const users = await (await adminListTicketsRoute({
      locals: adminLocals,
      url: new URL(`${origin}/api/admin/tickets?scope=users&status=active`)
    })).json();
    assert.equal(users.tickets.length, 0);

    // Future news/general broadcast helper sends per-user notifications cleanly.
    const sent = broadcastNotification(db, {
      kind: 'announcement',
      title: 'Library maintenance Sunday',
      body: 'Brief downtime expected around 09:00 UTC.',
      createdBy: 'admin@example.test',
      excludeEmail: 'admin@example.test'
    });
    assert.equal(sent.length, 2);
    assert.equal(listNotificationsForUser(db, 'alice@example.test').unreadCount, 1);
    assert.equal(listNotificationsForUser(db, 'bob@example.test').unreadCount, 1);
    assert.equal(listNotificationsForUser(db, 'admin@example.test').unreadCount, 0);

    // Mark all read clears Alice without affecting Bob.
    const markAll = await markReadRoute({
      locals: userALocals,
      request: jsonRequest(`${origin}/api/notifications/read`, 'POST', { all: true })
    });
    assert.equal((await markAll.json()).unreadCount, 0);
    assert.equal(listNotificationsForUser(db, 'bob@example.test').unreadCount, 1);
  });
});

test('multipart JPG screenshots are validated, protected, deleted, and included in backups', async () => {
  await withEnvironment(async (directory) => {
    const db = getDatabase();
    seedProducts(db);

    // Reject spoofed non-JPEG file even when MIME says image/jpeg.
    const badForm = new FormData();
    badForm.append('ticket', JSON.stringify({
      productId: 'p-plain',
      operatingSystem: 'win',
      description: 'Bad attachment test'
    }));
    badForm.append('images', new File([Buffer.from('not a jpeg')], 'fake.jpg', { type: 'image/jpeg' }));
    const rejected = await createTicketRoute({
      locals: userALocals,
      request: new Request(`${origin}/api/tickets`, { method: 'POST', headers: { Origin: origin }, body: badForm })
    });
    assert.equal(rejected.status, 400);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tickets').get().n, 0);

    // Accept valid JPG screenshot atomically with ticket creation.
    const goodForm = new FormData();
    goodForm.append('ticket', JSON.stringify({
      productId: 'p-plain',
      operatingSystem: 'linux',
      description: 'GUI artifact on launch.'
    }));
    goodForm.append('images', new File([validJpegBytes], 'error screen.jpg', { type: 'image/jpeg' }));
    const createdRes = await createTicketRoute({
      locals: userALocals,
      request: new Request(`${origin}/api/tickets`, { method: 'POST', headers: { Origin: origin }, body: goodForm })
    });
    assert.equal(createdRes.status, 201);
    const { ticket } = await createdRes.json();
    assert.equal(ticket.attachments.length, 1);
    const attId = ticket.attachments[0].id;

    // Owner and admin can view screenshot; Bob cannot.
    const ownerView = await getAttachmentRoute({ locals: userALocals, params: { id: ticket.id, attachmentId: attId } });
    assert.equal(ownerView.status, 200);
    assert.equal(ownerView.headers.get('content-type'), 'image/jpeg');
    assert.equal(ownerView.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await getAttachmentRoute({ locals: adminLocals, params: { id: ticket.id, attachmentId: attId } })).status, 200);
    assert.equal((await getAttachmentRoute({ locals: userBLocals, params: { id: ticket.id, attachmentId: attId } })).status, 403);

    // Backups include tickets/ folder and count.
    const backup = await createBackup({ db, dataDirectory: directory, backupDirectory: path.join(directory, 'backups') });
    const extractTo = path.join(directory, 'extracted');
    await mkdir(extractTo);
    await extractTar({ file: path.join(directory, 'backups', backup.name), cwd: extractTo });
    const ticketFiles = await readdir(path.join(extractTo, 'tickets'));
    assert.equal(ticketFiles.length, 1);
    const manifest = JSON.parse(await readFile(path.join(extractTo, 'manifest.json'), 'utf8'));
    assert.equal(manifest.ticketAttachmentCount, 1);
    const copy = new Database(path.join(extractTo, 'soundvault.sqlite'), { readonly: true });
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM tickets').get().n, 1);
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM ticket_attachments').get().n, 1);
    copy.close();

    // Add second screenshot via dedicated endpoint, then remove the first.
    const extraForm = new FormData();
    extraForm.append('image', new File([validJpegBytes], 'second.jpg', { type: 'image/jpeg' }));
    const extraRes = await uploadAttachmentRoute({
      locals: userALocals,
      params: { id: ticket.id },
      request: new Request(`${origin}/api/tickets/${ticket.id}/attachments`, { method: 'POST', headers: { Origin: origin }, body: extraForm })
    });
    assert.equal(extraRes.status, 201);
    assert.equal((await extraRes.json()).ticket.attachments.length, 2);

    const deleteRes = await deleteAttachmentRoute({
      locals: userALocals,
      params: { id: ticket.id, attachmentId: attId },
      request: new Request(`${origin}/api/tickets/${ticket.id}/attachments/${attId}`, { method: 'DELETE', headers: { Origin: origin } })
    });
    assert.equal(deleteRes.status, 200);
    assert.equal((await deleteRes.json()).ticket.attachments.length, 1);
    assert.equal((await getAttachmentRoute({ locals: userALocals, params: { id: ticket.id, attachmentId: attId } })).status, 404);
  });
});
