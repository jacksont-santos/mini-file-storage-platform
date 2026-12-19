// Child process used only by the manual validation harness. No metrics endpoint.
require('../dist/main.js');
const timer = setInterval(() => {
  if (process.connected) process.send({ memory: process.memoryUsage() });
}, 50);
timer.unref();
