# Gearshift Robotics website (FTC Team 37419)

A fast, static team website hosted on **GitHub Pages**. Team admins edit it through **Pages CMS**, a free admin dashboard, so nobody needs to write code to update the site.

## How it works

```
Admin edits in Pages CMS ──save──▶ commit to this GitHub repo
                                        │
                     GitHub Actions runs build.mjs (about 1 minute)
                                        │
                     GitHub Pages publishes the new site on your domain
```

- **All content** (text, team members, news, outreach, photos) lives in `content/` and `media/`.
- **`build.mjs`** turns that content into plain HTML. It has no dependencies and no secrets.
- **`.pages.yml`** tells Pages CMS which fields to show in the admin dashboard.
- **Nothing private is in the website code.** The contact form uses Formspree, and its form URL is meant to be public.

---

## One-time setup (about 30 minutes)

### 1. Put the files in your GitHub repository

> ⚠️ Save the old site first. On GitHub, open your repo, click the branch menu, and create a branch called `old-site`. That keeps a copy of the current site.

The easiest way is **GitHub Desktop** or the command line. Uploading through the GitHub website can skip the hidden files `.pages.yml` and `.github/`, and the site needs both.

```bash
git clone https://github.com/YOUR-ACCOUNT/YOUR-REPO.git
cd YOUR-REPO
git rm -r -q .                                # remove the old site (it's saved in old-site)
# copy everything from this folder in, including .pages.yml, .github/ and .gitignore
git add -A
git commit -m "New Gearshift Robotics website"
git push
```

> If the old site had a `CNAME` file, you don't need it anymore. You'll set the domain in step 2.

### 2. Turn on GitHub Pages with GitHub Actions

1. In the repo, go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Under **Custom domain**, type your domain again (for example `www.yourdomain.org`) and click **Save**. Your DNS settings don't change.
4. Check **Enforce HTTPS** once it becomes available.
5. Go to the **Actions** tab. The **Deploy website** workflow should run and turn green. Your site is live.

### 3. Set up the admin dashboard (Pages CMS)

1. Go to **https://app.pagescms.org** and sign in with the GitHub account that owns the repo.
2. When asked, **install the Pages CMS GitHub App**, and give it access to this repository only.
3. Open the repository. You should see **News**, **Website pages**, and **Site settings** in the sidebar.

**Adding admins.** In Pages CMS, open **Collaborators → Invite collaborator** and enter an email address. Invited people don't need a GitHub account. For one shared team login, invite a team email address that your coach controls, and only share it with team admins.

### 4. Contact form (already set up with FormSubmit)

GitHub Pages can't send email by itself, so the form sends messages through **FormSubmit** (formsubmit.co) to `contact@gearshiftrobotics.com`. There's no account to create.

1. After the site is live, send a test message from the Contact page.
2. The first time, FormSubmit emails `contact@gearshiftrobotics.com` an **activation link**. Click it. Messages are delivered after that.
3. To change where messages go, edit **Site settings → Contact form endpoint** (`https://formsubmit.co/ajax/` + the email).

Spam protection: a hidden "honeypot" field (`_honey`), a 30-second resend limit, and FormSubmit's own filtering.

### 5. Fill in your real information

In Pages CMS, go through this list:

- [ ] **Site settings → Tagline** and **Social media links.**
- [ ] **Our Team → Team members.** Add a photo and a one-line description for each of the 10 members.
- [ ] **Our Team → Coaches and mentors.**
- [ ] **Home → Hero → Team photo**, plus the other placeholder photos.
- [ ] **About Us → Our story.** This section stays hidden until you write it.
- [ ] **BIOBUZZ 2027.** Season overview, robot name, description, mechanisms, and engineering topics.
- [ ] **Outreach → Outreach events** and **Gallery photos.**
- [ ] **Contact → Joining the team → How to get involved.**

Each blank spot shows a dashed "coming soon" placeholder on the site, never a fake photo or made-up fact.

---

## Handy extras

- **Admin shortcut:** go to `yourdomain/admin/` to jump to the dashboard. It isn't linked anywhere on the site and is hidden from search engines. It's only a shortcut, though: sign-in protection comes from Pages CMS.
- **Automatic content checks:** after each save, open the repo's **Actions** tab and click the latest run. Yellow warnings flag missing images, photos without descriptions, oversized photos, an incomplete email, or a contact form that isn't connected. Warnings never stop the site from publishing.
- **Link previews:** when someone shares the site in a text message, Discord, or social media, the preview shows `assets/img/social-preview.png`. If you change the logo or tagline, replace that image with a new 1200 × 630 one.
- **News feed (RSS):** `yourdomain/news/feed.xml` is created once **Website address** is set and at least one post is published.
- **Sponsors:** sponsor logos appear on the Contact page only after you add them under **Contact → Sponsors**. Add confirmed sponsors only.
- **Quick facts strip** under the home hero (**Home → At a glance**). Keep these facts true and up to date.

## Everyday editing

| I want to… | Do this in Pages CMS |
|---|---|
| Post news | **News → Add entry**, write it, turn off **Draft**, then **Save** |
| Save a news post without publishing | Leave **Draft** on and **Save** |
| Hide a section | Open the page, find the section, turn off **Show this section on the website**, then **Save** |
| Reorder sections | Open the page and move items up or down in **Page sections**, then **Save** |
| Add or reorder team members | **Our Team → Team members** |
| Add photos | Use any image field, or the **Media library** (PNG, JPG, WebP; 5 MB max) |

**Important:** clicking **Save** publishes. Each save goes live on the website about 1 minute later. Pages CMS keeps unsaved work in your browser until you save.

**Tips for photos:** resize photos to about 1600 px wide before uploading so pages load fast. Always fill in the "Image description" field. To replace a photo, choose a new image in the same field. Don't delete files from the media library while a page still uses them.

---

## What this setup does and doesn't do

Your spec asked for some admin features that a free, static setup can't fully provide. Here's how each one is handled:

| Spec item | This site |
|---|---|
| Shared admin login | Invite one shared team email in Pages CMS. Sign-in, password storage, and account security are handled by Pages CMS and GitHub, not by this site. |
| Drafts | **News** posts have a real Draft switch. Page sections can be hidden. Other page edits go live when you save. |
| Preview before publishing | **Not included.** Pages CMS has no preview. To review big changes first, an admin can make them on a separate branch in Pages CMS and merge later. |
| Visual click-on-the-page editor | **Not included.** Editing is form-based (Pages CMS). |
| Reorder sections and members | Yes, in Pages CMS lists. Layouts are fixed, so nothing can break the design. |
| Create new pages | Not allowed, as the spec asks. The seven pages are fixed. |
| Contact form → email | Yes, via Formspree. |
| Image storage | Images are stored in the repo's `media/` folder (permanent, versioned). |

If the team later needs a true visual editor or preview, the next step would be a database-backed setup such as Supabase. That's more work to build and maintain.

---

## For developers

```bash
node build.mjs                                    # builds into _site/
python3 -m http.server 8080 --directory _site     # preview at http://localhost:8080
```

Node 20 or newer. No `npm install` needed.

- Pages, sections, and their order come from `content/*.json`. Each page renderer lives in `build.mjs` (`HOME`, `ABOUT`, `TEAM`, …).
- Styles: `assets/css/style.css` (brand colors at the top; light and dark themes use CSS variables).
- If you add a field, add it to `.pages.yml` too so admins can edit it.
- `BASE_PATH` is set automatically by the workflow, so the site also works at `username.github.io/repo-name` before the custom domain is connected.

**Brand:** primary `#A4DDED` · secondary `#004953` · accent `#FF7A3D` · fonts Space Grotesk (headings, navigation) and Inter (body).
