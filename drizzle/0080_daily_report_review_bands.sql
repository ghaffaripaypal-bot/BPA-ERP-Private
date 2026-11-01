CREATE TABLE IF NOT EXISTS daily_report_review_bands (
 report_id TEXT PRIMARY KEY NOT NULL REFERENCES daily_report_reviews(report_id), band INTEGER NOT NULL CHECK(band IN (1,2,3,4,5))
);
