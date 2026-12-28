const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const config = require("../config/env");
const separate = process.env.SAMPLE_ONLY === "1";
let members;

// A second model registry on the existing pool keeps populate() within scope.
// Never switch global collection names while other requests are running.
function memberModels() {
  if (!separate) return mongoose.models;
  if (!members) {
    const db = mongoose.connection.useDb(mongoose.connection.name);
    for (const model of Object.values(mongoose.models)) {
      db.model(model.modelName, model.schema.clone(), "members_" + model.collection.name);
    }
    members = db.models;
  }
  return members;
}

function signedScope(token, challenge) {
  try {
    const payload = jwt.verify(token, config.JWT_SECRET,
      challenge ? {audience:"second-factor"} : {});
    if (!challenge && payload.aud) return false;
    // Tokens from before registration opened only belong to seed accounts.
    return payload.scope !== "members";
  } catch {
    return false;
  }
}

module.exports = async function accountScope(req, res, next) {
  try {
    const route = req.path.toLowerCase().replace(/\/+$/,"");
    let sample = false;
    if (separate) {
      if (route === "/auth/register" || route === "/auth/login") {
        const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : "";
        const match = email ? {email} : phone ? {phone} : null;
        sample = !!(match && await mongoose.models.User.exists(match));
        if (route === "/auth/register" && sample)
          return res.status(409).json({message:"Email already registered. Please sign in."});
      } else if (route === "/auth/login/verify-2fa") {
        sample = signedScope(req.body?.tempUserId, true);
      } else {
        sample = signedScope(req.get("Authorization")?.replace(/^Bearer /,""),false);
      }
    }
    req.scope = sample ? "sample" : "members";
    req.models = sample ? mongoose.models : memberModels();
    next();
  } catch (error) {
    next(error);
  }
};
