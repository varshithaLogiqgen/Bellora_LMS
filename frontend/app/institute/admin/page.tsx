import Link from "next/link";
import InstituteAdminDashboard from "../_components/InstituteAdminDashboard";
import styles from "../../company/_components/BelloraDashboard.module.css";

export default function InstituteAdminPage() {
  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>Institute Admin Dashboard</h1>
          <p>Manage institute users, courses, and batches from a single place.</p>
        </div>
        <div className={styles.headingActions}>
          <Link href="/institute/admin/people" className={styles.outlineButton}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <line x1="19" y1="8" x2="19" y2="14" />
              <line x1="22" y1="11" x2="16" y2="11" />
            </svg>
            Add user
          </Link>
          <Link href="/institute/admin/courses" className={styles.outlineButton}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
            </svg>
            Create course
          </Link>
          <Link href="/institute/admin/batches" className={styles.primaryButton}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="12 2 2 7 12 12 22 7 12 2" />
              <polyline points="2 17 12 22 22 17" />
              <polyline points="2 12 12 17 22 12" />
            </svg>
            Create batch
          </Link>
        </div>
      </div>
      <InstituteAdminDashboard />
    </>
  );
}
