import { JobsManager } from "../MentorPanel/pages/Jobs";
import type { Job } from "../../context/DataProvider";

export type JobOpening = Job;

export default function UploadCV() {
  return <JobsManager recruiterView />;
}
