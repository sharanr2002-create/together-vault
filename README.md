# Together Vault

**Every Memory. Every Moment. Together.**

A private shared photo and video gallery PWA, completely separate from TYAARA.

## Publish the website

Pages source should be set to **GitHub Actions** in repository Settings → Pages. A push to `main` triggers deployment.
A GitHub Actions workflow is included at `.github/workflows/pages.yml` and deploys the site whenever you push to `main`.
1. Open repository **Settings → Pages**.
2. Under **Build and deployment → Source**, select **GitHub Actions**.
3. Open the **Actions** tab and confirm the Pages workflow completes successfully.

Your site will then be available at `https://sharanr2002-create.github.io/together-vault/`.

## Configure its own Supabase backend
1. Create a NEW Supabase project exclusively for Together Vault. Do not reuse TYAARA's project.
2. Create a Storage bucket named `vault-media` and make sure it is **Private**.
3. Open Supabase SQL Editor and run the full `supabase/schema.sql` script.
4. In Supabase Project Settings → API, copy the Project URL and anon/publishable key.
5. Replace `YOUR_SUPABASE_PROJECT_URL` and `YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY` at the top of `app.js` with those values and commit the change.
6. In Supabase Auth settings, configure email confirmation and allowed redirect URLs for your GitHub Pages address.

Never put a service-role key in browser code. Do not make the storage bucket public.

## Included in this first build
- Responsive maroon-and-champagne-gold design and infinity mark.
- Installable PWA shell.
- Email/password account creation and sign-in.
- Create a vault with a private access code, or join using that code.
- Shared gallery, image/video previews, search and sorting.
- Original-file uploads (no client-side media compression).
- Private signed preview URLs and membership-based database/storage policies.

## Important limitations
Supabase free-tier storage and bandwidth have limits. No unlimited-storage promise is made. This first version uses standard uploads; reliable large 4K video uploads may need resumable uploads and depend on Supabase plan, browser and network. Email invitation links, uploader attribution, download/share controls, deletion UI and storage meter are follow-up features. Test with two non-sensitive accounts before adding personal media.
