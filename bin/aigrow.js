#!/usr/bin/env node
if (Number(process.versions.node.split('.')[0]) < 20) {
  console.error(`aigrow needs Node.js 20 or later. This is ${process.version}.`);
  process.exit(1);
}
const { main } = await import('../src/main.js');
process.exitCode = await main(process.argv.slice(2));
