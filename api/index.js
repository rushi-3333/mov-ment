const mongoose = require("../server/connection");
let connecting;
module.exports = async function handler(req, res) {
  try {
    const config = require("../server/config/env");
    const app = require("../server/index");
    if (mongoose.connection.readyState !== 1) {
      connecting ??= mongoose.connect(config.MONGO_URI, { maxPoolSize: 6, serverSelectionTimeoutMS: 6000 })
        .finally(() => { connecting = undefined; });
      await connecting;
    }
    return app(req, res);
  } catch {
    res.status(503).json({ message: "Booking service unavailable" });
  }
};
