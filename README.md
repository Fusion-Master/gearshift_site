# Gearshift Robotics website (FTC Team 37419)

The team website at **gearshiftrobotics.com**. It's a fast static site on **GitHub Pages**, with a Google Sites–style **visual editor** at **gearshiftrobotics.com/admin** so anyone on the team can update it without code.

## How it works

```
Site editor (/admin) ──Save draft──▶ cms-draft branch   (not live)
                     ──Publish────▶ main branch ──▶ GitHub Actions runs build.mjs ──▶ live site (~1 min)
```

- **Content** (text, team members, news, outreach, photos) lives in `content/*.json` and `media/`.
- **`lib/render.mjs`** draws every page. The build and the editor's live preview use the same code, so the preview matches the real site.
- **`build.mjs`** turns the content into plain HTML. It has no dependencies and no secrets.
- **`admin/`** is the visual editor. **`.pages.yml`** configures Pages CMS, a backup form-style editor. Both edit the same files.

---

## Using the site editor

1. Go to **gearshiftrobotics.com/admin** and sign in with the team access token (see below).
2. Pick a page on the dashboard.
3. Edit it:
   - **Type over text.** Click any heading or paragraph on the page and type.
   - **Replace a photo.** Click it, then choose **Upload new** or **Media library**.
   - **Edit a whole section.** Click it to open its settings in the side panel: buttons, lists, team members, and so on.
   - **Change the layout.** The **Sections** tab lets you drag sections or use the ↑ ↓ arrows to reorder them, the 👁 button to hide or show one, and **+ Add a section**.
   - **Preview other screens.** The buttons at the top show the page on desktop, tablet, phone, or in dark mode.
4. **Save draft** (or Cmd/Ctrl+S) keeps your work without putting it on the live site.
5. **Publish** puts the draft live in about a minute.

The status pill shows where you are: **Unsaved changes** → **Draft saved · not live yet** → **Published**. Unsaved edits are also kept in your browser, so a closed tab doesn't lose work.

**News:** open **News** and choose **+ New post**. New posts start as drafts. Turn on **Show this post on the website**, then Publish.

**Team members, outreach events, gallery photos, sponsors:** click that section on the page. Its list appears in the side panel, where you can add, edit, reorder, or remove items.

**Site settings** (dashboard tile): team name, logo, email, contact form key, and social links.

**Media library:** search, upload, **Replace image** (every page using it updates), or delete unused images. Uploads are resized automatically to load fast.

### The team access token (one-time setup)

The editor signs in with a GitHub **fine-grained personal access token** that can only edit this one repository.

1. Sign in to GitHub with an account that can edit **Fusion-Master/gearshift_site**.
2. Go to **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token** (direct link: https://github.com/settings/personal-access-tokens/new).
3. Name it "Site editor" and pick an expiration date (for example, the end of the season).
4. **Repository access → Only select repositories →** `gearshift_site`.
5. **Repository permissions:** **Contents → Read and write**. Optionally add **Actions → Read-only**, which lets the editor tell you when the site is live.
6. Click **Generate token** and copy it. Share it only with team admins, like a password.

To **change the password**, delete the token on GitHub and make a new one. Anyone using the old token is signed out right away.

The token is stored only in the browser of whoever signs in. It is never in the website code. After 5 wrong tries, sign-in pauses for a minute.

---

## Contact form

GitHub Pages can't send email itself, so the form uses **Web3Forms**, which is free.

1. Find out which real inbox `contact@gearshiftrobotics.com` forwards to. That forwarding is set up at your domain registrar, under **Redirect Email** / **Email Forwarding**.
2. Go to **https://web3forms.com**, enter **that real inbox's address**, and click **Create Access Key**. The key arrives by email.
3. In the site editor, open **Site settings → Web3Forms access key**, paste the key, and **Publish**.
4. Send a test message from the Contact page.

If sending ever fails, visitors get a clear error and a one-click "Email us instead" link with their message already filled in, so nothing is lost. Until a Web3Forms key is set, the form falls back to FormSubmit, which needs a one-time activation link that it emails to `contact@gearshiftrobotics.com`.

---

## Deployment (already set up)

- **Settings → Pages → Source:** GitHub Actions. **Custom domain:** `gearshiftrobotics.com`.
- Every push to `main` runs `.github/workflows/deploy.yml`. Check the **Actions** tab for status and content warnings, such as missing photos, missing image descriptions, or oversized images.
- The `cms-draft` branch holds unpublished drafts and is never deployed.

## Backup editor: Pages CMS

**app.pagescms.org** (sign in with GitHub) edits the same content with forms. It saves straight to `main`, so its edits go live right away. Use it if the visual editor ever has trouble.

## For developers

```bash
node build.mjs                                    # builds into _site/
python3 -m http.server 8080 --directory _site     # preview at http://localhost:8080
```

- Node 20 or newer, and no `npm install` needed.
- If you add a content field, add it to `.pages.yml` and `admin/schema.json` too. Both editors read their field lists from those files.
- Brand: primary `#A4DDED`, secondary `#004953`, accent `#FF7A3D`. Fonts: Space Grotesk and Inter.
- The previous site is saved on the `old-site` branch.
