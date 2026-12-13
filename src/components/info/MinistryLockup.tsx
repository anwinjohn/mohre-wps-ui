export default function MinistryLockup() {
  return (
    <div
      className="ministry"
      aria-label="Ministry of Human Resources and Emiratisation"
    >
      <div className="ministry-text">
        <span className="ministry-ar" lang="ar" dir="rtl">
          وزارة الموارد البشرية
          <br />
          والتوطين
        </span>
        <span className="ministry-en">
          Ministry of Human Resources
          <br />
          and Emiratisation
        </span>
      </div>
      {/* Replace with the official emblem asset supplied by Brand/Legal */}
      <span className="ministry-emblem" aria-hidden="true" />
    </div>
  );
}
