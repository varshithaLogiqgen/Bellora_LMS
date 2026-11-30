"use client";

import styles from "../../../company/_components/BelloraDashboard.module.css";

export default function AdminProfilePage() {
  return (
    <div className={styles.panel}>
      <div className={styles.panelHeading}>
        <div>
          <h2>My Profile</h2>
          <p>View and update your personal information.</p>
        </div>
      </div>
      <p className={styles.empty}>Profile details will appear here.</p>
    </div>
  );
}
