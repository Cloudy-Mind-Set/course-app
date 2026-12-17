# LearnLive — Course Enrollment & Razorpay Payment Platform

LearnLive ek full-stack web application hai jisme users signup/login kar sakte hain, available courses dekh sakte hain, Razorpay test/live checkout ke zariye enroll kar sakte hain, aur apni dashboard par purchased/unlocked courses access kar sakte hain.

---

## 1. Project Overview & Tech Stack

- **Backend:** Node.js, Express (`server.js`)
- **Database:** PostgreSQL (Supabase Pooler connection via `pg` / `Pool`)
- **Authentication:** `bcryptjs` (password hashing) + `jsonwebtoken` (`JWT_SECRET` ke saath Bearer token auth)
- **Payments:** Razorpay Node SDK (`razorpay`) + HMAC SHA-256 signature verification (`crypto`)
- **Frontend:** Static HTML pages (`index.html`, `login.html`, `courses.html`, `dashboard.html`) served via `npx serve .` (ya static server)

---

## 2. Repository Structure

| File / Folder | Purpose |
| :--- | :--- |
| `server.js` | Express API routes, PostgreSQL pool config, JWT middleware, aur Razorpay order/payment verification |
| `index.html` | Home / landing page |
| `login.html` | User signup aur login interface |
| `courses.html` | Courses catalog aur enrollment / payment trigger page |
| `dashboard.html` | Logged-in user ka dashboard jahan unlocked courses dikhte hain |
| `package.json` & `package-lock.json` | Project dependencies (`express`, `pg`, `razorpay`, `bcryptjs`, `jsonwebtoken`, `cors`, `dotenv`) |
| `.env.example` | Required environment variables ka template (without real secrets) |
| `.gitignore` | `.env`, `node_modules/`, aur system files ko Git tracking se rokne ke liye |

> **Note:** `node_modules/` aur `.env` GitHub par push nahi kiye jaate. Naye setup mein `npm install` aur `.env` creation zaroori hai.

---

## 3. Environment Variables (`.env`)

Root folder mein `.env.example` ko copy karke `.env` banayein:

```bash
cp .env.example .env
```

`.env` ke andar yeh variables set karein:

```env
PORT=5000
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@<pooler-host>:6543/postgres
RAZORPAY_KEY_ID=rzp_test_your_key_id
RAZORPAY_KEY_SECRET=your_razorpay_secret
JWT_SECRET=meri_course_site_ka_secret_987654
```

### Important Notes on Database & SSL
- Supabase connection pooler use karte waqt `server.js` mein `ssl: { rejectUnauthorized: false }` configured hai (WSL/proxy/SSL chain issues avoid karne ke liye).
- `.env` mein trailing `\r` (CRLF) ya extra spaces na hon (`sed -i "s/\r$//" .env` se clean kar sakte hain).

---

## 4. Database Schema (PostgreSQL / Supabase)

`server.js` ke routes ke hisaab se aapke database mein yeh tables hone chahiye:

1. **`users`**
   - `id` (Primary Key, Serial/UUID)
   - `name` (Text, Not Null)
   - `email` (Text, Unique, Not Null)
   - `password_hash` (Text, Not Null)

2. **`courses`**
   - `id` (Primary Key)
   - `slug` (Text, Unique)
   - `title` (Text, Not Null)
   - `description` (Text)
   - `price_inr` (Integer/Numeric — INR amount)
   - `video_url` (Text — unlocked course content URL)

3. **`enrollments`**
   - `id` (Primary Key)
   - `user_id` (References `users.id`)
   - `course_id` (References `courses.id`)
   - `razorpay_order_id` (Text)
   - `razorpay_payment_id` (Text)
   - `status` (Text — `"pending"` ya `"paid"`)
   - `paid_at` (Timestamp)
   - Unique constraint on `(user_id, course_id)` (kyunki `create-order` mein `ON CONFLICT (user_id, course_id)` use hota hai)

---

## 5. Backend API Endpoints (`server.js`)

| Method & Route | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/config` | Public | Frontend ko `razorpayKeyId` return karta hai |
| `POST /api/signup` | Public | Validate inputs (`name`, `email`, `password` >= 6 chars), duplicate email (`409`) check, bcrypt hash, insert in `users`, JWT return (`201`) |
| `POST /api/login` | Public | Email lookup + `bcrypt.compare`, valid hone par 7-day JWT aur user info return |
| `GET /api/courses` | Public | `courses` table se `id`, `slug`, `title`, `description`, `price_inr` ordered by `id ASC` return karta hai |
| `POST /api/create-order` | Bearer JWT | Course exist check, already `"paid"` enrollment check, Razorpay order (`amount: price_inr * 100`, `INR`) create, `enrollments` mein `"pending"` upsert |
| `POST /api/verify-payment` | Bearer JWT | HMAC SHA-256 signature (`razorpay_order_id|razorpay_payment_id` with `RAZORPAY_KEY_SECRET`) verify karke enrollment ko `"paid"` mark karta hai |
| `GET /api/my-courses` | Bearer JWT | Logged-in user ke `"paid"` enrolled courses (`JOIN courses`) `paid_at DESC` order mein return karta hai |

---

## 6. Fresh Setup / Laptop Format Restore Guide

Jab bhi laptop format ho ya naye Linux/WSL/PC environment mein project dobara chalana ho:

### Step 1: System tools install karein
- **Git**
- **Node.js** (LTS recommended) aur **npm**

### Step 2: Repository clone karein
```bash
mkdir -p ~/projects
cd ~/projects
git clone https://github.com/Cloudy-Mind-Set/course-app.git
cd course-app
```

### Step 3: Dependencies install karein
```bash
npm install
```

### Step 4: `.env` configure karein
```bash
cp .env.example .env
# .env khol kar DATABASE_URL, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, aur JWT_SECRET bharein
```

### Step 5: Backend aur Frontend servers start karein
- **Terminal 1 (Backend API — Port 5000):**
  ```bash
  cd ~/projects/course-app
  node server.js
  ```
- **Terminal 2 (Frontend Static Server):**
  ```bash
  cd ~/projects/course-app
  npx serve .
  ```

---

## 7. Pushing Future Changes to GitHub

Jab bhi aap code mein koi naya feature ya fix add karein:

```bash
cd ~/projects/course-app
git status
git add .
git commit -m "Describe your change clearly"
git push
```

---

## 8. Troubleshooting Common Issues

- **`ENETUNREACH` while connecting to Postgres:** Supabase pooler host/port verify karein (`aws-1-eu-west-1.pooler.supabase.com:6543`) aur IPv4/IPv6 network connectivity check karein.
- **`SELF_SIGNED_CERT_IN_CHAIN`:** Ensure `new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })` in `server.js` aur process restart (`Ctrl + C` -> `node server.js`).
- **`ERR_CONNECTION_REFUSED` on frontend port:** Check karein ki `npx serve .` terminal abhi bhi active hai aur band nahi hua.
- **Missing Git author on first commit:** Set `git config --global user.name "..."` aur `git config --global user.email "..."`.
