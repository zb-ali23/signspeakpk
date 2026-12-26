# SignSpeakPK security monitoring and incident response

## Triage and evidence

1. Confirm the event with the UTC timestamp and the API response's server-generated `X-Request-ID`. Check the restricted signed audit log for account changes, actions and results.
2. Record the incident window, event names, request IDs, affected features and operator actions in the restricted incident record. Keep credentials, headers, form bodies, translations and private media out of tickets and exports.
3. Preserve relevant logs and audit records under the approved policy. Verify audit seals and use immutable external evidence to investigate missing or rolled-back records.
4. Test the mitigation with synthetic data. Confirm expected traffic and alert delivery before closing the incident.

## Compromised accounts

1. Confirm ownership through the approved recovery process. Have an authorized administrator revoke active sessions and suspend the account if abuse continues.
2. Recover access through the supported password reset and MFA recovery flows. Review linked Google identities, device activity and recent administrator grants or role changes.
3. Restore access after recovery and MFA checks succeed. Verify that old sessions have expired and that administrative actions appear in the signed audit log.

## Leaked credentials

1. Identify the issuer, scope and exposure window from deployment and secret metadata. Restrict access while arranging approved revocation or rotation with the credential owner.
2. Update the secret store, verify that consumers use the replacement and retire the exposed credential. Handle MFA and audit keys through their separate recovery procedures to preserve enrollment and historical verification.
3. Review repository history, CI artifacts and restricted deployment logs for affected resources. Revoke affected sessions where applicable and use the approved evidence retention and repository remediation process.

## Provider abuse and critical failures

1. Compare policy rejections and server failures with aggregate provider usage, rate limits and billing metrics. Check them against application quotas and deployment budgets.
2. Apply approved containment at the provider and application boundary. Restrict the affected integration or credential and tighten budgets and quotas while preserving consent and account isolation.
3. Validate recovery with synthetic inputs in staging. Check error rates, latency and SMTP alerts before restoring normal capacity.

## Staging setup

Route JSON messages from the `backend.security_audit` logger to restricted, encrypted centralized logging. Keep query, header and body capture disabled at the proxy and monitoring collector. Keep Uvicorn access logs and database command tracing disabled in production. Forward signed MongoDB audit records to immutable storage under a separate collector identity. If tailing the audit collection via MongoDB change streams, scope its `find` and `changeStream` permissions to that collection. Keep retention administration separate from application and collector identities. Reconcile signed record IDs against the immutable copy to detect deletion or rollback.

Set `SSP_SECURITY_ALERT_EMAIL` and use the existing SMTP settings for alerts to a monitored inbox. Alerts are deduplicated by category and fixed time window. Verify delivery, escalation and retention using synthetic incidents under EXT-09. [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)
