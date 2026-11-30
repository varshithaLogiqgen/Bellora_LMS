import InstituteMyCourses from "../../_components/InstituteMyCourses";
import styles from "../../../company/_components/BelloraDashboard.module.css";

export default function InstituteStudentMyCoursesPage() {
  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <h1>My courses</h1>
          <p>Your enrolled batches and learning progress.</p>
        </div>
      </div>
      <InstituteMyCourses />
    </>
  );
}
