/* The command as a person runs it, but for the address: node test/run.js ADDRESS [words]. */
import { main } from '../src/main.js';

const [address, ...words] = process.argv.slice(2);
process.exitCode = await main(words, { address });
