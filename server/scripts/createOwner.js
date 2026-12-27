const config = require("../config/env");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
async function main() {
  if (process.env.SAMPLE_ONLY === "1" || !config.OWNER_EMAIL || config.OWNER_PASSWORD.length < 16) throw Error();
  await mongoose.connect(config.MONGO_URI);
  if (await User.exists({role:"owner"})) throw Error();
  await User.create({name:config.OWNER_NAME,email:config.OWNER_EMAIL,role:"owner",
    passwordHash:await bcrypt.hash(config.OWNER_PASSWORD,12)});
}
main().catch(()=>{console.error("Owner creation stopped. Check the environment and existing accounts.");process.exitCode=1;}).finally(()=>mongoose.disconnect());
