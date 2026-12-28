import 'reflect-metadata';
import { createApp } from './app.module.js';
import { readConfig } from './config.js';

const config = readConfig(process.env);
const app = await createApp(config);
app.enableShutdownHooks();
await app.listen(config.port, config.host);
