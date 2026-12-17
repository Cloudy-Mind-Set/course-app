require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const Razorpay = require('razorpay');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Login zaroori hai' });

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Session expire ho gaya, dobara login karein' });
  }
}

app.get('/api/config', (req, res) => {
  res.json({ razorpayKeyId: process.env.RAZORPAY_KEY_ID });
});

app.post('/api/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password || password.length < 6) {
      return res.status(400).json({ error: 'Naam, valid email aur kam se kam 6 character ka password dein' });
    }

    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email.toLowerCase()]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Yeh email pehle se registered hai' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email',
      [name.trim(), email.toLowerCase().trim(), passwordHash]
    );

    const user = result.rows[0];
    const token = jwt.sign({ userId: user.id, name: user.name }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.status(201).json({ message: 'Account ban gaya!', token, user });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error during signup' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const result = await pool.query('SELECT id, name, email, password_hash FROM users WHERE email = $1', [
      (email || '').toLowerCase().trim()
    ]);
    const user = result.rows[0];

    if (!user || !(await bcrypt.compare(password || '', user.password_hash))) {
      return res.status(401).json({ error: 'Galat email ya password' });
    }

    const token = jwt.sign({ userId: user.id, name: user.name }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error during login' });
  }
});

app.get('/api/courses', async (req, res) => {
  try {
    const result = await pool.query('SELECT id, slug, title, description, price_inr FROM courses ORDER BY id ASC');
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Courses load nahi ho sake' });
  }
});

app.post('/api/create-order', authMiddleware, async (req, res) => {
  try {
    const { courseId } = req.body;
    const courseRes = await pool.query('SELECT id, title, price_inr FROM courses WHERE id = $1', [courseId]);
    const course = courseRes.rows[0];
    if (!course) return res.status(404).json({ error: 'Course nahi mila' });

    const alreadyPaid = await pool.query(
      "SELECT id FROM enrollments WHERE user_id = $1 AND course_id = $2 AND status = 'paid'",
      [req.user.userId, course.id]
    );
    if (alreadyPaid.rows.length > 0) {
      return res.status(400).json({ error: 'Aapne yeh course pehle hi kharid liya hai' });
    }

    const order = await razorpay.orders.create({
      amount: course.price_inr * 100,
      currency: 'INR',
      receipt: `c_${course.id}_u_${req.user.userId}_${Date.now()}`
    });

    await pool.query(
      `INSERT INTO enrollments (user_id, course_id, razorpay_order_id, status)
       VALUES ($1, $2, $3, 'pending')
       ON CONFLICT (user_id, course_id)
       DO UPDATE SET razorpay_order_id = EXCLUDED.razorpay_order_id, status = 'pending'`,
      [req.user.userId, course.id, order.id]
    );

    res.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      courseTitle: course.title
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Order create karne mein dikkat aayi' });
  }
});

app.post('/api/verify-payment', authMiddleware, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, courseId } = req.body;
    const body = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest('hex');

    if (expectedSignature !== razorpay_signature) {
      return res.status(400).json({ error: 'Payment signature verify nahi ho saka' });
    }

    await pool.query(
      `UPDATE enrollments
       SET status = 'paid', razorpay_payment_id = $1, paid_at = CURRENT_TIMESTAMP
       WHERE razorpay_order_id = $2 AND user_id = $3 AND course_id = $4`,
      [razorpay_payment_id, razorpay_order_id, req.user.userId, courseId]
    );

    res.json({ success: true, message: 'Payment safal! Course aapke dashboard mein unlock ho gaya hai.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Payment verification mein error aaya' });
  }
});

app.get('/api/my-courses', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.id, c.slug, c.title, c.description, c.video_url, e.paid_at
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       WHERE e.user_id = $1 AND e.status = 'paid'
       ORDER BY e.paid_at DESC`,
      [req.user.userId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Enrolled courses fetch nahi ho sake' });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
