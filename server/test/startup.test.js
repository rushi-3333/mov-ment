const test = require("node:test");
const assert = require("node:assert/strict");
const { fork } = require("node:child_process");

// Run the actual standalone entry point, delaying only its database connection.
if (process.env.MOV_TEST_BOOT === "1") {
  require("../services/database").connectWithDevFallback = async () => {
    await new Promise(resolve => setTimeout(resolve, 100));
    process.send("connected");
    return true;
  };
  require("express").application.listen = () => {
    process.send("listening");
    return {};
  };
} else {
  test("the standalone API waits for MongoDB before accepting logins", async t => {
    const child = fork(require.resolve("../index"), [], {
      execArgv: ["--require", __filename],
      env: {
        PATH: process.env.PATH, MOV_TEST_BOOT: "1",
        MONGO_URI: "mongodb://127.0.0.1:27017/rushi_movment",
        JWT_SECRET: "test-only-standalone-placeholder-value",
      },
    });
    t.after(() => child.kill("SIGKILL"));
    const events = [];
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error("Startup timed out")), 8000);
      child.on("message", event => {
        events.push(event);
        if (event === "listening") {
          clearTimeout(timeout);
          resolve();
        }
      });
    });
    assert.deepEqual(events, ["connected", "listening"]);
  });
}
