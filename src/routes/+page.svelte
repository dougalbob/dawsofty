<script>
  import App from '../App.svelte';
  import '../app.css';

  let { data } = $props();
</script>

<App catalog={data.catalog} initialScanStatus={data.scanStatus} canScan={data.canScan} canEdit={data.canEdit} role={data.role} canPersonalize={data.canPersonalize} />
