Implement Placement Exams end to end in Bellora Institute LMS. Institute Admins use AI to draft exams, eligible students take them in fullscreen, and admins review results, confirm a shortlist, and publish it through the existing Announcements feature.

The fullscreen rule is exact: the first exit gives a warning, the second exit gives a final warning, and the third exit automatically submits the exam using the answers saved on the server. This flow runs in a regular browser using its Fullscreen API.

## 1. Inspect and reuse the existing project

- Read the repo instructions and inspect Institute Admin and Student navigation, assessments, auth and membership checks, OpenRouter integration, Announcements, and PostgreSQL migrations.
- Add Placement Exams to the Institute Admin and Student sidebars. Reuse existing Bellora components, API conventions, and assessment logic where they fit. Preserve the existing assessment and Interview Prep workflows.
- Implement the feature across Next.js, Express, and PostgreSQL. Continue beyond the audit and verify the working flow.

## 2. Admin exam creation

- Give Institute Admins a form for exam title, eligible batches, topics, difficulty, question count, duration, and marks per question. Use MCQs, one attempt per student, and automatic scoring for this first version.
- Add “Generate Questions with AI.” Reuse the server-side OpenRouter integration. Generate questions, options, and one correct answer per question. Validate the output before saving it as a draft. Preserve existing draft edits if generation fails.
- Let the admin review and edit questions, options, and answer keys before publishing. Publish a fixed exam version so active attempts and prior results cannot change when an admin edits a later draft.
- Restrict exam creation, AI generation, publishing, results, and shortlisting to authorized Institute Admins. Use the authenticated institute and verify batch ownership on the server.

## 3. Student exam and fullscreen rule

- Show eligible published exams. Before “Start Exam,” explain the duration, one-attempt rule, and fullscreen policy in plain language.
- Request fullscreen from the Start Exam click. Create the timed attempt only once the browser enters fullscreen. If fullscreen is denied or unsupported, explain how to retry without consuming the attempt.
- Listen for a transition from fullscreen to non-fullscreen while an attempt is active. Count one exit per transition. Count another exit only after the student has re-entered fullscreen.
  - Exit 1: “Warning 1 of 2. Return to fullscreen to continue.”
  - Exit 2: “Final warning. Leaving fullscreen again will submit your exam.”
  - Exit 3: Auto-submit immediately. Never offer a third warning or another Return to Fullscreen action.
- After exits 1 and 2, block access to questions and answer controls until the student clicks “Return to fullscreen” and fullscreen is restored. Keep the timer running throughout.
- Persist the exit count with the attempt in PostgreSQL. On refresh or reconnect, restore the same attempt, saved answers, remaining time, and warning count. Require fullscreen again before showing questions. Resume an existing warning without counting it twice. Do not use tab visibility or window blur as extra exit counters.
- Make fullscreen event reporting idempotent. A duplicate delivery or retry must not increase the count twice. If reporting fails, keep the exam controls blocked and retry the same event before allowing the student to continue. Treat browser events as session signals and describe the feature accurately in the UI.

## 4. Autosave, AI restrictions, and submission

- Use a server-owned start time and deadline. Autosave answers to the active attempt and show clear “Saving,” “Saved,” and retry states. Restore the latest server-saved answers on reload.
- Use one server-side finalization flow for manual submission, timer expiry, and the third fullscreen exit. Record the submission reason and score exactly once. Make concurrent or repeated requests safe. Reject answer changes after the deadline or finalization, and ensure expired attempts finalize even if the exam page is closed.
- Auto-submit using the answers already saved on the server. Show a clear confirmation such as “Exam submitted after 3 fullscreen exits.”
- While an attempt is active, hide Bellora’s AI controls in the exam and block that student’s access to Bellora AI endpoints on the backend, including Ask Bellora and AI Interview Prep where applicable. Check the active attempt server-side so another tab cannot bypass the restriction. Restore normal AI access when the attempt ends.
- Student exam responses must contain only the questions, options, and allowed attempt metadata. Keep answer keys and admin-only results out of student API responses and page payloads.

## 5. Results, shortlist, and Announcements

- Show admins an exam results table with student, batch, score, submission time, fullscreen exit count, and submission reason. Make “Auto-submitted after 3 fullscreen exits” easy to identify.
- Let the admin suggest a shortlist using a minimum score or top-N rule. Show ties at the cutoff and let the admin review and confirm the final list. Keep results and fullscreen incidents private to authorized admins.
- Add “Create Shortlist Announcement.” Open a prefilled draft in Bellora’s existing Announcements workflow for the relevant batches. Include only student identifiers appropriate for that audience. Let the admin preview, edit, and explicitly publish the draft. Keep scores and fullscreen incidents out of the post.

## 6. Design and verify

- Design it like a senior product designer working inside Bellora. Keep the exam white-first, calm, and readable. Give the timer, question progress, and save status clear placement. Use restrained blue for primary actions and amber for warnings. Make warning dialogs brief, accessible, and focused on the next action.
- Verify with a sample SQL and Aptitude exam. Test fullscreen entry, warnings on exits 1 and 2, and automatic submission on exit 3. Confirm that two warnings allow a return and the third exit never does.
- Test refresh after a warning, duplicate events, denied fullscreen, interrupted autosave, deadline expiry, and concurrent submission requests. Verify that students cannot use Bellora AI during an active attempt and cannot see answer keys or another student's results.
- Verify the admin can see the final score and submission reason, confirm a shortlist, and publish it from Announcements.
- Run the relevant repo checks. Report the files changed, the migration path and exact pgAdmin or CLI steps, the flows actually verified, and any remaining blockers.