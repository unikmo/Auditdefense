# AuditDefend security boundary — Phase 1

## Current state

The repository and preview are **synthetic-data only**. PHI is not approved for ingestion.

The Evidence Verification preview therefore stores only redacted evidence references, local filenames and document-location descriptions in browser `localStorage`. Selecting a file does not upload or persist its contents. This behavior is a product-flow demonstration, not secure evidence storage.

## Required before any PHI

1. Execute an appropriate HIPAA/BAA review for every vendor handling ePHI.
2. Verify VPS access controls, SQLite file permissions, session secrets and audit logging.
3. Enable authentication with MFA/role strategy appropriate to the deployment.
4. Provision organization membership server-side; do not trust client-supplied `orgId`.
5. Keep the SQLite database outside the web root and test deny-by-default authenticated access.
6. Add malware/quarantine controls for uploaded files before files can enter the evidence workflow.
7. Encrypt data in transit and at rest using approved platform controls; document key-management decisions.
8. Establish retention/deletion policy and immutable evidence/provenance strategy.
9. Add security logging for reads, exports, counsel sharing and case-binder generation.
10. Complete incident-response, access-review and backup/restore procedures.

## Current rule posture

- Unauthenticated workspace writes: denied.
- Session cookies: HttpOnly, SameSite=Lax, signed.
- SQLite database: stored outside the web root.
- Service-account private keys: prohibited from source control and browser code.

## Legal boundary

AuditDefend organizes evidence and surfaces review signals. It does not determine legal entitlement to recoupment, represent a provider, or replace qualified counsel.
