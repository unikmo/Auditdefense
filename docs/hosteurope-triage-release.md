# Heaude — public triage patch (Host Europe only)

This patch is a static marketing and client-side triage change. It does not modify authentication, case databases, payments, PHI readiness, storage rules, DNS, or provider/attorney authorization.

## Acceptance

- Marketing footer removed the document-storage warning. Human review and legal disclaimer remain. Specific no-PHI / upload restrictions remain on the calculator, provider onboarding, contact and case environments.
- Homepage and provider audit CTAs lead to /triage.html; membership and attorney-linked onboarding remain unchanged.
- User enters aggregate amount, count, payer and issue category, notice response date and optional complexity flags. Nothing is transmitted. Case fee uses existing standard pricing, with scope review for more than 500 lines, multiple payers, or unstructured data. Suggested internal calendar milestones are explicitly not legal deadlines, and no legal liability or recovery prediction is given. Calendar and print export work locally.
- Only selecting Continue to case setup carries explicit aggregate fields to the existing onboarding page using a single-use, 15-minute same-tab session record. Account sign-in and actual payer-name entry remain required. No payment is collected by the calculator.
- Full npm check and desktop/mobile local browser tests passed. Sample case $64,733 / 60 lines → $999 standard indicative fee; downloadable ICS and local prefill verified; no external requests made during triage.
- Official context: https://www.hhs.gov/hipaa/for-professionals/special-topics/de-identification/index.html and https://www.cms.gov/files/document/medicare-overpayments.pdf. No compliance certification or legal/clinical outcome asserted.

## Host Europe deployment

Use the existing Heaude document root on Host Europe. **Do not deploy via Vercel, Supabase, Firebase Hosting or Netlify.** Existing repo's old hosting config is not a deployment instruction for this patch. Verify the live document-root mapping and back up affected files before replacing them. Upload only reviewed changed public files (provided as a patch ZIP with paths relative to document root), leaving existing server .htaccess, auth settings and all other products intact. The new /triage.html and /provider-onboarding.html links use actual filenames so no additional rewrite is required. Deploy the new triage assets and onboarding script before replacing the entry pages. Verify HTTPS on the public domain, no footer warning, correct pricing whitespace, open calculator from hero, complete a fabricated case, verify calendar/export and onboarding handoff without submitting an account or any patient data. Rollback by restoring the backed-up public files if verification fails.

Status: source and test preview complete; live deployment not verified. No external provider was used or configured.

## Reference-based evidence follow-up

Original payer letters and clinical records stay in the provider/counsel's authorized device or storage. No actual documents are uploaded, opened, OCRed or analyzed by this sample. Record only de-identified references (anonymous source code, document type, page/section, version context and non-identifying observation). Local selection stores an anonymous indicator, not the filename, path or contents; earlier stored filename metadata is replaced with the indicator on workspace load. Both provider and counsel confirm de-identification before saving. Linking evidence and transmission references marks the case ready for human review, not proven. Real case tenancy, cross-user authenticated evidence sharing, local document processing and security/legal acceptance are separate production gates. No claim of HIPAA compliance or certification is made solely from local processing or no upload.
