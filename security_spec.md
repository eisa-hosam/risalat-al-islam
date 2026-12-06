# Security Specification — رسالة الإسلام

## 1. Data Invariants
1. **Owner-Only Publishing**: Only the verified platform owner (`eh1329706@gmail.com` with `email_verified == true`) can create, update, hide, show, or delete documents in `/videos/{videoId}` and `/video_controls/{videoId}`.
2. **Visitor Submission Containment**: Verified visitors may only create documents in `/video_submissions/{submissionId}` with `status == "pending"` and `submittedBy == request.auth.uid`. Visitors can never write `status: "approved"` or publish directly to `/videos`.
3. **Public Visibility Isolation**: Unauthenticated and non-admin visitors can only read `/videos` where `status == "published"`. Hidden videos (`status == "hidden"`) and other users' pending submissions are strictly unreadable by non-admins.
4. **Immutable Audit Fields & Server Timestamps**: `createdAt`, `createdBy`, `submittedBy`, and `authorId` cannot be altered on update. All `createdAt` and `updatedAt` fields must equal `request.time`.
5. **Verified Comment Containment & Moderation**: Only verified users may create comments with `authorId == request.auth.uid` and `status == "visible"`. Only the author may edit their own comment text, and only the platform owner (`isAdmin()`) may hide/show or delete any comment.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. Non-admin creates a `/videos` document with `status: "published"`.
2. Non-admin updates a `/videos` document to `status: "hidden"`.
3. Non-admin deletes a `/videos` document.
4. Non-admin lists `/videos` without filtering `status == "published"`.
5. Unauthenticated visitor creates a `/video_submissions` or `/video_comments` document.
6. Visitor creates a `/video_submissions` document with `status: "approved"` (state shortcutting) or a `/video_comments` document with `status: "hidden"`.
7. Visitor creates a `/video_submissions` or `/video_comments` document with `submittedBy` / `authorId` set to another user's UID (identity spoofing).
8. Visitor creates a `/video_submissions` or `/video_comments` document with an extra ghost field `isAdminApproved: true` (shadow field).
9. Visitor reads another user's `/video_submissions` document or lists hidden comments.
10. Admin impersonation with `email == "eh1329706@gmail.com"` and `email_verified == false` (email spoofing).
11. Oversized `title` / `text` or document ID injection in `/video_submissions` or `/video_comments` (resource poisoning).
12. Client-forged `createdAt` timestamp not equal to `request.time` (temporal integrity bypass).
