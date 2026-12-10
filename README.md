# Daily Check-in

Automatically logs in once a day in the cloud (even when your PC/phone is off), clicks **Daily Check-in**, and cross-checks:

1. Button changes to **Come back Tomorrow!**
2. Points balance increases
3. 7-day check-in progress updates

---

## Setup Guide (5 Minutes, No Coding Needed)

### Step 1: Make your own private copy
1. Sign up/in at https://github.com.
2. Click **Use this template** → **Create a new repository**.
3. Name it `daily-checkin`, select **Private**, and click **Create repository**.

### Step 2: Add your login details (kept encrypted & private)
1. Go to **Settings** → **Secrets and variables** → **Actions**.
2. Click **New repository secret** and add:
   - `CHECKIN_BASE_URL` — the site's base eshop URL (without `/login`)
   - `CHECKIN_IDENTIFIER` — your login email *(or phone number without country code)*
   - `CHECKIN_PASSWORD` — your password
   - *(Optional, only if using phone login)*:
     - `CHECKIN_LOGIN_TYPE` = `contactno`
     - `CHECKIN_COUNTRY_CODE` = `+60`

### Step 3: Test it manually
1. Go to the **Actions** tab (enable workflows if prompted).
2. Click **Daily Check-in** → **Run workflow**.
3. Wait ~1.5 minutes for the green checkmark and check the run summary.

### Step 4: Automate it daily with cron-job.org *(Free)*
1. **Create a GitHub token:**
   - **GitHub → Settings (profile menu) → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
   - **Repository access:** **Only select repositories** → pick `daily-checkin`.
   - **Repository permissions → Actions:** **Read and write**.
   - Generate and copy the token.
2. **Create the daily job on https://cron-job.org:**
   - Sign up (free) → **Create Cronjob**.
   - **Title:** `Daily Check-in`
   - **URL:** *(replace `<YOUR_USERNAME>` and `<YOUR_REPO>`)*
     ```
     https://api.github.com/repos/<YOUR_USERNAME>/<YOUR_REPO>/actions/workflows/daily-checkin.yml/dispatches
     ```
   - **Schedule:** Every day at **09:00** (Timezone: `Asia/Kuala_Lumpur`).
   - **Advanced tab:**
     - **Request method:** `POST`
     - **Headers:**
       - `Accept`: `application/vnd.github+json`
       - `Authorization`: `Bearer <YOUR_GITHUB_TOKEN>`
       - `Content-Type`: `application/json`
       - `X-GitHub-Api-Version`: `2022-11-28`
     - **Request body:**
       ```json
       {"ref":"main","inputs":{"source":"cron"}}
       ```
   - Click **TEST RUN** (confirm **`204 No Content`**), then click **Create**!
