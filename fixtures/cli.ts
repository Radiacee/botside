import { CONTROL_PORT } from './manifest';
import { startFixtureServer } from './server';

// `pnpm fixtures`: every fixture site on its manifest port plus the control server, until
// SIGINT or SIGTERM.
async function main(): Promise<void> {
  const server = await startFixtureServer({ fixedPorts: true, control: true });
  for (const [publicOrigin, local] of Object.entries(server.hostMap)) {
    console.log(`${publicOrigin} -> ${local}`);
  }
  console.log(`control server on http://127.0.0.1:${CONTROL_PORT}`);

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    server.close().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error(error);
        process.exit(1);
      },
    );
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
