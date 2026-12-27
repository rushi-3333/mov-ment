const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const fs = require("node:fs");
const { randomBytes } = require("node:crypto");
const config = require("../config/env");
const User = require("../models/User");
const Event = require("../models/Event");

async function seed() {
  if (process.env.SAMPLE_ONLY !== "1" || !process.argv[2]) throw Error("Dedicated sample installation and private output file required");
  await mongoose.connect(config.MONGO_URI);
  if (await User.exists({}) || await Event.exists({})) throw Error("Refusing a populated database");
  const accounts = ["user", "manager", "admin", "owner"].map(role => ({
    role, login: randomBytes(7).toString("hex")+"@example.invalid",
    password: randomBytes(16).toString("hex")
  }));
  fs.writeFileSync(process.argv[2],JSON.stringify(accounts),{mode:0o600,flag:"wx"});
  const users = [];
  for (const a of accounts) {
    users.push(await User.create({name:"Event "+a.role, email:a.login, role:a.role,
      approved:true, passwordHash:await bcrypt.hash(a.password,12), location:{city:"Hyderabad"}}));
  }
  await Event.create({bookedBy:users[0]._id, assignedManager:users[1]._id, status:"accepted",
    type:"corporate",title:"Developer conference",guestCount:80, scheduledAt:new Date(Date.now()+14*86400000),
    location:{city:"Hyderabad",addressLine:"Conference Hall",pincode:"500001"}});
}
seed().catch(() => { console.error("Seeding stopped. Check the target and output file."); process.exitCode=1; })
  .finally(() => mongoose.disconnect());
