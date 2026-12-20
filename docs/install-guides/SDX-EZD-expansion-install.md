# Installing SDX and EZD drum expansion packs (Windows)

This guide applies to all Superior Drummer (SDX) and EZ Drummer (EZD) expansion packs. The example throughout is **EZX3_DryDrums**.

## Before you start

- Close your DAW before you move any files.
- Have the expansion pack archive ready to extract.

## Steps

### 1. Extract the expansion pack

Extract the archive until you have a folder similar to the one below.

![The extracted expansion pack, showing the EZX3_DryDrums and Midi folders](images/sdx-ezd-01-extracted-pack.png)

Depending on the release, the MIDI files may be inside the `EZX3_Expansion` folder. The process is the same.

### 2. Check the pack folder contents

The `EZX3_DryDrums` folder should contain these folders and files:

- `GraphicsV3` and `GraphicsV4X`
- `Sounds`
- `Aversion`, `Configs`, `Name` and `soundDB`

![The contents of the EZX3_DryDrums folder](images/sdx-ezd-02-pack-contents.png)

You may also see `Installer.exe` and `unst.exe`. You can ignore them: the expansion packs are already patched, so you only need to move the folders.

### 3. Move the pack folder into EZDrummer

Move the `EZX3_DryDrums` folder to this directory:

```
C:\Toontrack\EZDrummer
```

All Toontrack expansions live in this directory.

![The EZDrummer folder, with the pack folder moved into it](images/sdx-ezd-03-move-pack-folder.png)

### 4. Move the MIDI folders

The `Midi` folder inside the expansion pack contains two to four folders. Move each of them into the global Midi folder:

```
C:\Toontrack\EZDrummer\Midi
```

![The Midi folder inside the expansion pack](images/sdx-ezd-04-pack-midi-folder.png)

Follow these rules when you move them:

- The first folder is usually named `03@_EZX_LIBRARIES`. It should appear **only once** in the global Midi folder. If you have already installed an expansion pack, do not move a second copy.
- For this example, move only the pack-specific folder, `1956@EZX_DRY`, along with any others the pack contains.

![The EZDrummer folder, showing where the Midi folder sits](images/sdx-ezd-05-move-midi-folders.png)

### 5. Check the global Midi folder

Your global Midi folder should look like the example below. There should be a single `03@_EZX_LIBRARIES` folder. If this is your first expansion pack, you will see only `03@_EZX_LIBRARIES` and `1956@EZX_DRY`. Other packs will add more folders.

![The global Midi folder with a single 03@_EZX_LIBRARIES folder](images/sdx-ezd-06-global-midi-folder.png)

### 6. Restart your DAW

Restart your DAW. Superior Drummer should now show the new expansion pack and its MIDI files.

That is all there is to it.
