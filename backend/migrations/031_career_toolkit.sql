-- Career Toolkit: curated projects, learning roadmaps, resume drafts

-- ── Curated project briefs (shared content, not per-org) ─────────────────────
CREATE TABLE institute_career_projects (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                 TEXT UNIQUE NOT NULL,
  title                TEXT NOT NULL,
  topics               TEXT[] NOT NULL DEFAULT '{}',
  difficulty           TEXT NOT NULL CHECK (difficulty IN ('Beginner','Intermediate','Advanced')),
  estimated_hours      TEXT NOT NULL,
  description          TEXT NOT NULL,
  problem              TEXT NOT NULL,
  prerequisites        TEXT[] NOT NULL DEFAULT '{}',
  suggested_tools      TEXT[] NOT NULL DEFAULT '{}',
  milestones           JSONB NOT NULL DEFAULT '[]',
  what_you_demonstrate TEXT NOT NULL,
  links                JSONB NOT NULL DEFAULT '[]',
  linked_roadmap_slug  TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Student project progress (per org + per student) ─────────────────────────
CREATE TABLE institute_career_project_progress (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       UUID NOT NULL REFERENCES organizations(id),
  student_membership_id UUID NOT NULL REFERENCES memberships(id),
  project_id            UUID NOT NULL REFERENCES institute_career_projects(id),
  status                TEXT NOT NULL CHECK (status IN ('saved','in_progress','completed')) DEFAULT 'saved',
  repo_url              TEXT,
  demo_url              TEXT,
  student_description   TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_membership_id, project_id)
);

-- ── Learning roadmaps ─────────────────────────────────────────────────────────
CREATE TABLE institute_career_roadmaps (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                  TEXT UNIQUE NOT NULL,
  title                 TEXT NOT NULL,
  description           TEXT NOT NULL,
  topic                 TEXT NOT NULL,
  capstone_project_slug TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Roadmap steps ─────────────────────────────────────────────────────────────
CREATE TABLE institute_career_roadmap_steps (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  roadmap_id           UUID NOT NULL REFERENCES institute_career_roadmaps(id),
  position             INTEGER NOT NULL,
  title                TEXT NOT NULL,
  objective            TEXT NOT NULL,
  resource_url         TEXT NOT NULL,
  resource_label       TEXT NOT NULL,
  exercise             TEXT NOT NULL,
  completion_check     TEXT NOT NULL,
  interview_prep_topic TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (roadmap_id, position)
);

-- ── Student roadmap step progress ─────────────────────────────────────────────
CREATE TABLE institute_career_roadmap_progress (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       UUID NOT NULL REFERENCES organizations(id),
  student_membership_id UUID NOT NULL REFERENCES memberships(id),
  step_id               UUID NOT NULL REFERENCES institute_career_roadmap_steps(id),
  status                TEXT NOT NULL CHECK (status IN ('completed','skipped')),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_membership_id, step_id)
);

-- ── Resume drafts ─────────────────────────────────────────────────────────────
CREATE TABLE institute_career_resume_drafts (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       UUID NOT NULL REFERENCES organizations(id),
  student_membership_id UUID NOT NULL REFERENCES memberships(id),
  name                  TEXT NOT NULL DEFAULT 'My Resume',
  template              TEXT NOT NULL CHECK (template IN ('fresher','technical')) DEFAULT 'fresher',
  data                  JSONB NOT NULL DEFAULT '{}',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Seed: Curated projects ────────────────────────────────────────────────────
INSERT INTO institute_career_projects
  (slug, title, topics, difficulty, estimated_hours, description, problem, prerequisites,
   suggested_tools, milestones, what_you_demonstrate, links, linked_roadmap_slug)
VALUES
(
  'campus-placement-tracker',
  'Campus Placement Tracker',
  ARRAY['SQL','Python'],
  'Intermediate',
  '20–30 hours',
  'Build a relational database to track campus placement drives, student applications, and interview outcomes. Write analytical queries to generate placement reports that show how candidates advance through each round.',
  'Placement coordinators spend hours counting manually how many students applied, how many cleared aptitude tests, and how many received offers. This project solves that with a queryable database and automated reporting.',
  ARRAY['SQL JOINs','GROUP BY & aggregations','Subqueries','Basic data modeling'],
  ARRAY['PostgreSQL','Python','Pandas','psycopg2'],
  '[
    {"position":1,"title":"Design the schema","description":"Create tables for students, companies, placement drives, applications, and interview rounds."},
    {"position":2,"title":"Seed sample data","description":"Write INSERT statements or a Python script to populate 50+ students across 3 branches and 5+ companies."},
    {"position":3,"title":"Write core queries","description":"Query: students who cleared round 1 but not round 2, company-wise offer counts, branch-wise placement rate."},
    {"position":4,"title":"Build the funnel report","description":"Produce a summary: Company | Applied | Cleared Aptitude | Cleared Interview | Offers."},
    {"position":5,"title":"Export to CSV","description":"Use Python and psycopg2 or pandas to run the funnel query and export results to a CSV file."}
  ]',
  'You can design a normalized relational schema, write multi-table JOINs, aggregate data with GROUP BY and HAVING, and export results programmatically.',
  '[
    {"label":"PostgreSQL Tutorial — JOINs","url":"https://www.postgresqltutorial.com/postgresql-tutorial/postgresql-joins/","type":"Documentation"},
    {"label":"PostgreSQL Tutorial — Aggregate Functions","url":"https://www.postgresqltutorial.com/postgresql-tutorial/postgresql-aggregate-functions/","type":"Documentation"},
    {"label":"psycopg2 Usage Guide","url":"https://www.psycopg.org/docs/usage.html","type":"Documentation"},
    {"label":"Pandas read_sql reference","url":"https://pandas.pydata.org/docs/reference/api/pandas.read_sql.html","type":"Documentation"}
  ]',
  'sql-for-placements'
),
(
  'personal-finance-dashboard',
  'Personal Finance Dashboard',
  ARRAY['Python','Data Analysis'],
  'Beginner',
  '10–15 hours',
  'Analyze monthly expenses from a CSV file. Categorize transactions, compute totals and averages per category, and generate a text summary with a bar chart.',
  'Most people have no idea where their money goes. This project builds a simple but real analysis tool: load a CSV of transactions, categorize spending, and report insights.',
  ARRAY['Python basics','CSV file reading','Lists and dictionaries'],
  ARRAY['Python','Pandas','Matplotlib'],
  '[
    {"position":1,"title":"Create sample data","description":"Create a CSV with columns: Date, Description, Category, Amount."},
    {"position":2,"title":"Load and clean","description":"Read the CSV with pandas. Handle missing values and convert the Amount column to float."},
    {"position":3,"title":"Aggregate by category","description":"Use groupby to compute total and average spending per category."},
    {"position":4,"title":"Visualize","description":"Draw a bar chart of spending by category using Matplotlib."},
    {"position":5,"title":"Export summary","description":"Print a formatted report and save it as a text file."}
  ]',
  'You can read and clean a real-world CSV file, aggregate data with Pandas, draw a labeled bar chart, and export a formatted report.',
  '[
    {"label":"Pandas — Getting Started","url":"https://pandas.pydata.org/docs/getting_started/intro_tutorials/01_table_oriented.html","type":"Documentation"},
    {"label":"Matplotlib Pyplot Tutorial","url":"https://matplotlib.org/stable/tutorials/pyplot.html","type":"Documentation"}
  ]',
  'python-fundamentals'
),
(
  'student-performance-analyzer',
  'Student Performance Analyzer',
  ARRAY['Python','Data Analysis'],
  'Beginner',
  '8–12 hours',
  'Load a dataset of student marks, compute class and subject statistics, rank students, and produce a visual performance report.',
  'Teachers and coordinators need quick insights into class performance. This project builds a tool to load marks, compute statistics, and visualize subject-wise results.',
  ARRAY['Python basics','Lists and loops'],
  ARRAY['Python','Pandas','Matplotlib','Jupyter Notebook'],
  '[
    {"position":1,"title":"Create or find a dataset","description":"Create a CSV with student names and marks for 5 subjects, or find one on Kaggle."},
    {"position":2,"title":"Load and explore","description":"Use pandas to read the data, check shape, describe statistics, check for nulls."},
    {"position":3,"title":"Compute statistics","description":"Calculate mean, max, min per subject. Add a Total and Rank column."},
    {"position":4,"title":"Visualize","description":"Draw a grouped bar chart for subject-wise class averages. Draw a histogram of total marks."},
    {"position":5,"title":"Export","description":"Save the ranked dataframe to a new CSV. Print the top 5 and bottom 5 students."}
  ]',
  'You can explore a real dataset, compute descriptive statistics, rank rows, and produce multiple charts to communicate findings.',
  '[
    {"label":"Pandas — Intro Tutorials","url":"https://pandas.pydata.org/docs/getting_started/intro_tutorials/","type":"Documentation"},
    {"label":"Matplotlib — Quick Start Guide","url":"https://matplotlib.org/stable/tutorials/introductory/quick_start.html","type":"Documentation"},
    {"label":"Student Performance Dataset (Kaggle)","url":"https://www.kaggle.com/datasets/spscientist/students-performance-in-exams","type":"Dataset"}
  ]',
  'python-fundamentals'
),
(
  'job-application-dashboard',
  'Job Application Dashboard',
  ARRAY['Python','SQL','Web'],
  'Intermediate',
  '25–35 hours',
  'Build a web-based tracker for job applications. Store company, role, status, and interview notes in a SQLite database. Build a simple Flask interface to add, update, and view applications.',
  'Most students track applications in a spreadsheet and lose track of follow-ups. This project builds a real, persistent tracker with a web UI.',
  ARRAY['Python basics','SQL basics','HTML/CSS basics'],
  ARRAY['Python','Flask','SQLite','HTML','Bootstrap'],
  '[
    {"position":1,"title":"Design the schema","description":"Create a SQLite database with tables for companies, applications, and interview rounds."},
    {"position":2,"title":"Build CRUD routes","description":"Flask routes to add, update, and delete applications."},
    {"position":3,"title":"Build the UI","description":"Create HTML templates with Bootstrap. Show a table of applications with status badges."},
    {"position":4,"title":"Add filters","description":"Filter by company, status (Applied, Interview, Offer, Rejected), and date range."},
    {"position":5,"title":"Add a summary dashboard","description":"Show totals: Total applied, Interviews scheduled, Offers received."}
  ]',
  'You can design a database schema, build a full CRUD web API in Flask, connect a frontend, and filter and present data cleanly.',
  '[
    {"label":"Flask Quickstart","url":"https://flask.palletsprojects.com/en/latest/quickstart/","type":"Documentation"},
    {"label":"Python sqlite3 module","url":"https://docs.python.org/3/library/sqlite3.html","type":"Documentation"},
    {"label":"Bootstrap 5 Docs","url":"https://getbootstrap.com/docs/5.3/getting-started/introduction/","type":"Documentation"}
  ]',
  NULL
),
(
  'data-pipeline-placements',
  'Data Pipeline for Placement Reports',
  ARRAY['Python','SQL','Data Engineering'],
  'Advanced',
  '40–60 hours',
  'Build an automated ETL pipeline that reads placement data from CSV exports, cleans and transforms it with Pandas, loads it into a PostgreSQL reporting table, and generates a formatted summary report on a schedule.',
  'Placement offices receive data in inconsistent formats from multiple sources. An ETL pipeline standardizes, cleans, and loads the data automatically — ready for analysis any time.',
  ARRAY['Python','SQL','Pandas','PostgreSQL basics','ETL concepts'],
  ARRAY['Python','Pandas','SQLAlchemy','PostgreSQL','schedule'],
  '[
    {"position":1,"title":"Define the target schema","description":"Design the reporting table in PostgreSQL with clean, standardized columns."},
    {"position":2,"title":"Build the extractor","description":"Read multiple CSV files. Handle different column names and formats gracefully."},
    {"position":3,"title":"Build the transformer","description":"Normalize company names, convert dates, fill missing values, deduplicate rows."},
    {"position":4,"title":"Build the loader","description":"Use SQLAlchemy to UPSERT rows into PostgreSQL. Handle constraint violations."},
    {"position":5,"title":"Schedule and run","description":"Use the Python schedule library to run the pipeline every hour."},
    {"position":6,"title":"Generate the report","description":"Query the reporting table and generate a CSV and a printed placement summary."}
  ]',
  'You can design an end-to-end ETL pipeline, handle messy real-world data, write idempotent database loaders, and schedule automated jobs.',
  '[
    {"label":"SQLAlchemy Core — Getting Started","url":"https://docs.sqlalchemy.org/en/20/core/tutorial.html","type":"Documentation"},
    {"label":"Pandas Data Cleaning","url":"https://pandas.pydata.org/docs/getting_started/intro_tutorials/06_calculate_statistics.html","type":"Documentation"},
    {"label":"Python schedule library","url":"https://schedule.readthedocs.io/en/stable/","type":"Documentation"},
    {"label":"PostgreSQL UPSERT","url":"https://www.postgresqltutorial.com/postgresql-tutorial/postgresql-upsert/","type":"Documentation"}
  ]',
  'data-engineering-foundations'
);

-- ── Seed: Roadmaps ────────────────────────────────────────────────────────────
INSERT INTO institute_career_roadmaps (slug, title, description, topic, capstone_project_slug) VALUES
(
  'sql-for-placements',
  'SQL for Placements',
  'Master SQL from basics to placement-ready analytics. Work through SELECT queries, JOINs, aggregations, window functions, and real-world reporting. Finish with the Campus Placement Tracker project.',
  'SQL',
  'campus-placement-tracker'
),
(
  'python-fundamentals',
  'Python Fundamentals',
  'Build a solid Python foundation from scratch. Cover variables, control flow, functions, data structures, file I/O, and Pandas. Finish with a data analysis project.',
  'Python',
  'personal-finance-dashboard'
),
(
  'data-engineering-foundations',
  'Data Engineering Foundations',
  'Learn the skills to build real data pipelines. Cover advanced SQL, Python data manipulation, ETL design, database schemas, file formats, and automation. Finish with an end-to-end pipeline project.',
  'Data Engineering',
  'data-pipeline-placements'
);

-- ── Seed: SQL for Placements steps ───────────────────────────────────────────
INSERT INTO institute_career_roadmap_steps
  (roadmap_id, position, title, objective, resource_url, resource_label, exercise, completion_check, interview_prep_topic)
SELECT r.id, v.pos, v.title, v.obj, v.rurl, v.rlabel, v.exr, v.chk, v.topic
FROM institute_career_roadmaps r,
(VALUES
  (1,'SQL Basics & Your First Database',
   'Write SELECT queries with WHERE, ORDER BY, LIMIT, and DISTINCT. Understand NULL handling.',
   'https://www.postgresqltutorial.com/postgresql-tutorial/postgresql-select/',
   'PostgreSQL Tutorial — SELECT',
   'Create a students table. Insert 10 rows. Query all students sorted by name, then filter by department.',
   'Write a SELECT query with WHERE and ORDER BY without looking up syntax.',
   'SQL Basics'),
  (2,'Filtering & Sorting Data',
   'Use BETWEEN, IN, LIKE, IS NULL, and compound WHERE conditions to filter rows precisely.',
   'https://www.postgresqltutorial.com/postgresql-tutorial/postgresql-where/',
   'PostgreSQL Tutorial — WHERE clause',
   'Find students with CGPA between 7.0 and 9.5 in CS or IT branch. Find students with no email.',
   'Write a compound WHERE condition with AND, OR, IN, and IS NULL.',
   'SQL Filtering'),
  (3,'Joins & Relationships',
   'Join two or more tables with INNER JOIN and LEFT JOIN. Understand when each returns different rows.',
   'https://www.postgresqltutorial.com/postgresql-tutorial/postgresql-joins/',
   'PostgreSQL Tutorial — JOINs',
   'Join students with an applications table. List all students and their status, including those who have not applied.',
   'Join three tables and explain why LEFT JOIN returns more rows than INNER JOIN.',
   'SQL Joins'),
  (4,'Aggregations & GROUP BY',
   'Use COUNT, SUM, AVG, MAX with GROUP BY and HAVING to summarize data.',
   'https://www.postgresqltutorial.com/postgresql-tutorial/postgresql-aggregate-functions/',
   'PostgreSQL Tutorial — Aggregate Functions',
   'Count applications per company. Find companies with more than 10 applicants. Compute average CGPA per branch.',
   'Write a GROUP BY query with HAVING and explain when HAVING is needed instead of WHERE.',
   'SQL Aggregations'),
  (5,'Subqueries & CTEs',
   'Write subqueries in WHERE and FROM. Rewrite them as a WITH (CTE) for readability.',
   'https://www.postgresqltutorial.com/postgresql-tutorial/postgresql-subquery/',
   'PostgreSQL Tutorial — Subqueries',
   'Find students who applied but received no offer. Rewrite the query as a CTE.',
   'Write a correlated subquery and explain the difference between a subquery and a CTE.',
   'SQL Subqueries'),
  (6,'Window Functions',
   'Use RANK(), ROW_NUMBER(), and LAG() with PARTITION BY to rank and analyze trends.',
   'https://www.postgresqltutorial.com/postgresql-window-function/postgresql-window-function/',
   'PostgreSQL Tutorial — Window Functions',
   'Rank students by CGPA within each branch. Compute a running count of applications received per day.',
   'Write a window function query with PARTITION BY and ORDER BY without help.',
   'SQL Window Functions'),
  (7,'SQL for Placement Analysis',
   'Apply all skills to write a full placement analytics query: stage-by-stage funnel, offer rate, company leaderboard.',
   'https://mode.com/sql-tutorial/sql-business-analytics/',
   'Mode Analytics — SQL for Business',
   'Write the placement funnel: Applied → Aptitude Cleared → Interview Cleared → Offer. Output one row per company.',
   'You have a working funnel query and can explain every JOIN and aggregation in it.',
   'SQL Analytics')
) AS v(pos,title,obj,rurl,rlabel,exr,chk,topic)
WHERE r.slug = 'sql-for-placements';

-- ── Seed: Python Fundamentals steps ──────────────────────────────────────────
INSERT INTO institute_career_roadmap_steps
  (roadmap_id, position, title, objective, resource_url, resource_label, exercise, completion_check, interview_prep_topic)
SELECT r.id, v.pos, v.title, v.obj, v.rurl, v.rlabel, v.exr, v.chk, v.topic
FROM institute_career_roadmaps r,
(VALUES
  (1,'Python Setup & Core Syntax',
   'Write Python programs with variables, data types, arithmetic, and string formatting.',
   'https://docs.python.org/3/tutorial/introduction.html',
   'Python Official Tutorial — Introduction',
   'Write a script that asks for a student name and CGPA, then prints a formatted admission message.',
   'Write a Python script using input(), print(), and string formatting.',
   'Python Basics'),
  (2,'Control Flow & Functions',
   'Write if/elif/else conditions, for and while loops, and define reusable functions.',
   'https://docs.python.org/3/tutorial/controlflow.html',
   'Python Official Tutorial — Control Flow',
   'Write a function grade(cgpa) returning Distinction, First Class, Second Class, or Pass.',
   'Write a function, call it with different inputs, and explain how return differs from print.',
   'Python Control Flow'),
  (3,'Lists, Dicts & Comprehensions',
   'Store and manipulate data in lists and dicts. Use list comprehensions to filter and transform.',
   'https://docs.python.org/3/tutorial/datastructures.html',
   'Python Official Tutorial — Data Structures',
   'Start with a list of student dicts. Use a list comprehension to get names of students with CGPA > 8.',
   'Write a list comprehension with a condition and explain what it replaces.',
   'Python Data Structures'),
  (4,'File I/O & Error Handling',
   'Read from and write to files. Handle exceptions with try/except.',
   'https://docs.python.org/3/tutorial/inputoutput.html',
   'Python Official Tutorial — Input and Output',
   'Read a CSV of marks, sum each row, and write a new CSV with a Total column. Handle missing file gracefully.',
   'Read a CSV, process it, and write output without crashing on a missing file.',
   NULL),
  (5,'Pandas Essentials',
   'Load a CSV into a DataFrame. Filter, sort, group, and compute statistics on real data.',
   'https://pandas.pydata.org/docs/getting_started/intro_tutorials/01_table_oriented.html',
   'Pandas — 10 minutes to Pandas',
   'Load the student performance CSV. Compute mean marks per subject. Find the top 10 students by total marks.',
   'Load a CSV with pandas.read_csv, filter rows with boolean indexing, and use .groupby().mean().',
   'Python Pandas'),
  (6,'Data Visualization with Matplotlib',
   'Draw bar charts, histograms, and line plots. Label axes and add a title.',
   'https://matplotlib.org/stable/tutorials/pyplot.html',
   'Matplotlib — Pyplot Tutorial',
   'Draw a bar chart of average marks per subject. Draw a histogram of total marks distribution.',
   'Produce a labeled bar chart and histogram with one dataset.',
   NULL)
) AS v(pos,title,obj,rurl,rlabel,exr,chk,topic)
WHERE r.slug = 'python-fundamentals';

-- ── Seed: Data Engineering Foundations steps ─────────────────────────────────
INSERT INTO institute_career_roadmap_steps
  (roadmap_id, position, title, objective, resource_url, resource_label, exercise, completion_check, interview_prep_topic)
SELECT r.id, v.pos, v.title, v.obj, v.rurl, v.rlabel, v.exr, v.chk, v.topic
FROM institute_career_roadmaps r,
(VALUES
  (1,'Advanced SQL: Window Functions',
   'Write window functions (RANK, LAG, LEAD, cumulative SUM) for ranking and time-series analysis.',
   'https://www.postgresqltutorial.com/postgresql-window-function/postgresql-window-function/',
   'PostgreSQL Tutorial — Window Functions',
   'Compute a running total of applications per week. Rank companies by offer count. Use LAG for week-over-week change.',
   'Write a window function with PARTITION BY and explain when to use ROW_NUMBER vs RANK.',
   'SQL Window Functions'),
  (2,'Python for Data: Advanced Pandas',
   'Use advanced Pandas features: merge, pivot, reshape, and handle large DataFrames efficiently.',
   'https://pandas.pydata.org/docs/user_guide/merging.html',
   'Pandas — Merge, Join, and Concatenate',
   'Merge two DataFrames on a key column. Pivot a marks table from long to wide format.',
   'Merge two DataFrames and explain the difference between merge, join, and concat.',
   'Python Pandas'),
  (3,'ETL Concepts & Design Patterns',
   'Understand Extract-Transform-Load. Design idempotent pipelines. Handle schema evolution.',
   'https://www.ibm.com/topics/etl',
   'IBM — What is ETL?',
   'Design on paper: an ETL pipeline reading daily CSVs from three sources into one normalized table. Identify where validation happens.',
   'Explain the three ETL stages, what idempotent means, and why it matters for loaders.',
   NULL),
  (4,'Database Design & Normalization',
   'Normalize tables to 3NF. Design star schemas for analytics. Understand index cost.',
   'https://www.postgresql.org/docs/current/ddl.html',
   'PostgreSQL — Data Definition',
   'Take a flattened placement CSV and normalize it into at least 3 tables. Identify primary and foreign keys.',
   'Normalize a flat table to 3NF and explain when to denormalize for performance.',
   NULL),
  (5,'Data Pipeline Automation',
   'Schedule a Python script on a cron-style schedule using the schedule library. Add logging.',
   'https://schedule.readthedocs.io/en/stable/',
   'schedule — Python Job Scheduling',
   'Wrap an ETL script in a schedule job running every 5 minutes. Log each run start, end, and row count.',
   'Your pipeline runs on a schedule and logs each execution. Stop and restart it without data loss.',
   NULL),
  (6,'File Formats: CSV, JSON, Parquet',
   'Compare CSV, JSON, and Parquet for storage and performance. Read and write each with Pandas.',
   'https://pandas.pydata.org/docs/reference/api/pandas.DataFrame.to_parquet.html',
   'Pandas — to_parquet / read_parquet',
   'Read a large CSV, write as Parquet, compare file sizes. Load Parquet and run the same groupby. Time both.',
   'Read and write Parquet with pandas and explain why columnar formats are faster for analytics.',
   NULL),
  (7,'Build the Full Pipeline',
   'Combine everything: multi-source extract, clean transform, idempotent PostgreSQL load, schedule, Parquet archive.',
   'https://docs.sqlalchemy.org/en/20/core/tutorial.html',
   'SQLAlchemy Core — Getting Started',
   'Build the Data Pipeline for Placement Reports project. All six milestones. Run for 10 minutes and confirm idempotency.',
   'The complete pipeline runs, logs, and produces the same results on repeated runs.',
   NULL)
) AS v(pos,title,obj,rurl,rlabel,exr,chk,topic)
WHERE r.slug = 'data-engineering-foundations';
