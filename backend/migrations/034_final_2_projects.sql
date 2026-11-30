-- Migration 034: Final 2 projects to reach 100 total

INSERT INTO institute_career_projects
  (slug, title, topics, difficulty, estimated_hours, description, problem, prerequisites,
   suggested_tools, milestones, what_you_demonstrate, links, linked_roadmap_slug)
VALUES
(
  'python-websocket-chat',
  'WebSocket Chat with Python',
  ARRAY['Python','WebSockets'],
  'Intermediate',
  '14–18 hours',
  'Build a real-time terminal chat application using Python websockets library. Multiple clients connect to a server and messages broadcast to all connected users.',
  'Understanding WebSockets is essential for real-time apps. Building a chat server in Python teaches async I/O, event-driven programming, and broadcast patterns.',
  ARRAY['Python','Async basics','Networking basics'],
  ARRAY['Python','websockets','asyncio'],
  '[{"position":1,"title":"Basic server","description":"Create a WebSocket server with websockets.serve. Echo messages back to the sender."},{"position":2,"title":"Broadcast","description":"Maintain a set of connected clients. Broadcast each message to all clients."},{"position":3,"title":"Username handling","description":"First message from a client sets their username. Prepend username to all messages."},{"position":4,"title":"Join and leave events","description":"Broadcast a join/leave notification when a client connects or disconnects."},{"position":5,"title":"Chat history","description":"Store the last 50 messages in memory. Send history to new clients on connect."}]',
  'You can write asyncio WebSocket servers, manage connected client sets, broadcast events, and maintain in-memory message history.',
  '[{"label":"websockets library docs","url":"https://websockets.readthedocs.io/","type":"Documentation"}]',
  NULL
),
(
  'react-job-board',
  'Job Board App',
  ARRAY['React','APIs'],
  'Intermediate',
  '16–20 hours',
  'Build a job board that fetches listings from a public jobs API. Features: keyword search, category filter, save jobs, and application status notes.',
  'Job boards are a practical React project with real API data. They test async fetch, multi-filter state, and persistent saved state across page loads.',
  ARRAY['React','useState','useEffect','fetch API'],
  ARRAY['React','Remotive API','localStorage'],
  '[{"position":1,"title":"Fetch and display listings","description":"Fetch job listings from the Remotive API. Render as cards with title, company, location, and type."},{"position":2,"title":"Search and filter","description":"Filter by keyword and job type (full-time, remote, contract) simultaneously."},{"position":3,"title":"Job detail view","description":"Click a job to see the full description. Link to the original posting."},{"position":4,"title":"Save jobs","description":"Bookmark jobs with a star icon. Persist saved jobs in localStorage."},{"position":5,"title":"Application notes","description":"Add private notes to any saved job: status, interview date, and contact details."}]',
  'You can build a multi-filter search UI, persist structured bookmarks with notes in localStorage, and handle real-world API data.',
  '[{"label":"Remotive Jobs API","url":"https://remotive.com/api/remote-jobs","type":"Documentation"}]',
  NULL
);
