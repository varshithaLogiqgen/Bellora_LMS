"use client";
import InstituteTeacherDashboard from "../_components/InstituteTeacherDashboard";
import styles from "../../company/_components/BelloraDashboard.module.css";
import Link from "next/link";

export default function InstituteTeacherPage() {
  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>Teacher Dashboard</h1>
          <p>View your assigned batches and student rosters.</p>
        </div>
        <div className={styles.headingActions}>
          <Link href="/institute/teacher/batches" className={styles.outlineButton}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v16M4 12h16" /></svg>
            Add chapter
          </Link>
          <Link href="/institute/teacher/batches" className={styles.primaryButton}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
            Create assignment
          </Link>
        </div>
      </div>
      <InstituteTeacherDashboard />
    </>
  );
}
