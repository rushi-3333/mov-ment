const router = require("express").Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const speakeasy = require("speakeasy");
const config = require("../config/env");
require("../models/User");
require("../models/UserActivity");

// Register – sign up with email, phone optional
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, role, phone, city, area } = req.body || {};
    if ([name,email,password].some(v=>typeof v !== "string" || !v.trim()) ||
        [role,phone,city,area].some(v=>v!=null && typeof v!=="string"))
      return res.status(400).json({message:"Provide your name, email and password."});
    if (name.trim().length>100 || email.length>254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))
      return res.status(400).json({message:"Check your name and email address."});



    if (process.env.REGISTRATION_CLOSED === "1") return res.status(403).json({message:"Registration is temporarily unavailable."});
    if (typeof password !== "string" || password.trim().length < 10 || Buffer.byteLength(password) > 72)
      return res.status(400).json({message:"Use at least 10 characters and no more than 72 UTF-8 bytes."});
    const emailNorm = String(email).trim().toLowerCase();
    await req.models.User.init();
    const existing = await req.models.User.findOne({ email: emailNorm });
    if (existing) {
      return res.status(409).json({ message: "Email already registered" });
    }

    const r = (role || "user").toLowerCase();
    if (!["user", "manager"].includes(r)) {
      return res.status(400).json({ message: "Role must be user or manager" });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const user = await req.models.User.create({
      name: name.trim(),
      email: emailNorm,
      passwordHash,
      role: r,
      approved: r === "manager" ? false : true,
      phone: (phone && String(phone).trim()) ? String(phone).trim() : undefined,
      location: { city, area },
    });

    return res.status(201).json({
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      approved: user.approved,
    });
  } catch (err) {
    if (err.code===11000) return res.status(409).json({message:"Email already registered. Please sign in."});
    console.error("Registration failed",err.name);
    return res.status(500).json({ message: "Server error" });
  }
});

// Login – with email or phone
router.post("/login", async (req, res) => {
  try {
    const secret = config.JWT_SECRET;
    if (!secret) {
      console.error("Login: JWT_SECRET is not set");
      return res.status(500).json({
        message: config.isProduction
          ? "Server misconfigured"
          : "Server misconfigured (JWT_SECRET). Add it to server/.env and restart.",
      });
    }

    const { email, phone, password } = req.body;
    if (!password) {
      return res.status(400).json({ message: "Email or phone and password required" });
    }
    if (!email && !phone) {
      return res.status(400).json({ message: "Email or phone required" });
    }

    if (typeof password !== "string" || (email && typeof email !== "string") || (phone && typeof phone !== "string"))
      return res.status(400).json({message:"Invalid sign-in details."});
    const query = email ? { email: email.trim().toLowerCase() } : { phone: String(phone).trim() };
    const user = await req.models.User.findOne(query);
    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (user.role === "manager" && user.approved !== true) {
      return res.status(403).json({
        message: "Your manager account is pending approval. Please contact the admin.",
      });
    }

    if (user.twoFactorEnabled && user.twoFactorSecret) {
      return res.json({
        requireTwoFactor: true,
        tempUserId: jwt.sign({sub: String(user._id), scope:req.scope}, secret, {audience: "second-factor", expiresIn: "5m"}),
        message: "Enter the 6-digit code from your authenticator app",
      });
    }

    const payload = { id: String(user._id), role: user.role, scope: req.scope };
    const token = jwt.sign(payload, secret, { expiresIn: "7d" });
    req.models.UserActivity.create({ user: user._id, action: "login" }).catch(() => {});

    return res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error("Login error:", err.message || err);
    return res.status(500).json({ message: err.message || "Server error" });
  }
});

// Verify 2FA and complete login
router.post("/login/verify-2fa", async (req, res) => {
  try {
    const secret = config.JWT_SECRET;
    if (!secret) return res.status(500).json({ message: "Server misconfigured" });

    const { tempUserId, code } = req.body;
    if (!tempUserId || !code) {
      return res.status(400).json({ message: "User and verification code required" });
    }

    let challenge;
    try { challenge = jwt.verify(tempUserId, secret, {audience: "second-factor"}); }
    catch { return res.status(401).json({message:"Please sign in again."}); }
    const user = await req.models.User.findById(challenge.sub);
    if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
      return res.status(401).json({ message: "Invalid or expired. Please log in again." });
    }

    const valid = speakeasy.totp.verify({
      secret: user.twoFactorSecret,
      encoding: "base32",
      token: String(code).replace(/\s/g, ""),
      window: 1,
    });
    if (!valid) {
      return res.status(401).json({ message: "Invalid verification code" });
    }

    const payload = { id: String(user._id), role: user.role, scope: req.scope };
    const token = jwt.sign(payload, secret, { expiresIn: "7d" });
    req.models.UserActivity.create({ user: user._id, action: "login" }).catch(() => {});

    return res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error("Verify 2FA error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

// Enable 2FA – returns secret for authenticator app (call after login)
const auth = require("../middleware/auth");
router.post("/2fa/enable", auth(), async (req, res) => {
  try {
    const user = await req.models.User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const secret = speakeasy.generateSecret({ name: `Mov-Ment (${user.email})`, length: 20 });
    user.twoFactorSecret = secret.base32;
    user.twoFactorEnabled = true;
    await user.save();

    return res.json({
      secret: secret.base32,
      qrUrl: secret.otpauth_url,
      message: "Scan the QR code in your authenticator app, then verify with a code.",
    });
  } catch (err) {
    console.error("2FA enable error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

// Verify 2FA setup (user sends first code to confirm)
router.post("/2fa/verify", auth(), async (req, res) => {
  try {
    const { code } = req.body;
    const user = await req.models.User.findById(req.user.id);
    if (!user || !user.twoFactorSecret) return res.status(400).json({ message: "2FA not in progress" });

    const valid = speakeasy.totp.verify({
      secret: user.twoFactorSecret,
      encoding: "base32",
      token: String(code).replace(/\s/g, ""),
      window: 1,
    });
    if (!valid) return res.status(400).json({ message: "Invalid code. Try again." });

    return res.json({ message: "Two-factor authentication is now enabled." });
  } catch (err) {
    console.error("2FA verify error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

// Disable 2FA (requires password)
router.post("/2fa/disable", auth(), async (req, res) => {
  try {
    const { password } = req.body;
    const user = await req.models.User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json({ message: "Incorrect password" });

    user.twoFactorEnabled = false;
    user.twoFactorSecret = undefined;
    await user.save();

    return res.json({ message: "Two-factor authentication disabled." });
  } catch (err) {
    console.error("2FA disable error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

module.exports = router;

