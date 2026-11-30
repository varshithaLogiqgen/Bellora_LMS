import InstituteCertificates from "../../_components/InstituteCertificates";
import styles from "../../../company/_components/BelloraDashboard.module.css";

export default function InstituteStudentCertificatesPage() {
  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>Certificates</h1>
          <p>View and download certificates for completed courses.</p>
        </div>
      </div>
      <InstituteCertificates />
    </>
  );
}
