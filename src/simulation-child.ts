// Only synthetic data. The parent accepts one fixed scenario argument.
switch (process.argv[2]) {
  case 'success':
    console.error('synthetic diagnostic');
    console.log(JSON.stringify({ ok: true }));
    break;
  case 'non-json':
    console.log('synthetic invalid output');
    break;
  case 'failed':
    console.log(JSON.stringify({ ok: false }));
    break;
  case 'wait':
    setTimeout(() => process.exit(1), 60_000);
    break;
  default:
    process.exitCode = 2;
}
