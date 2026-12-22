-- Run supabase.sql first to create the event tables.
-- Keep the starter event IDs and descriptions in sync with
-- tech-main/app/events/starter-catalog.ts.
INSERT INTO public.departments (name)
VALUES ('CSE')
ON CONFLICT DO NOTHING;

WITH cse_department AS (
  SELECT id
    FROM public.departments
   WHERE lower(name) = 'cse'
),
starter_events (
  id,
  title,
  category,
  description,
  poster_url,
  venue,
  capacity,
  team_format
) AS (
  VALUES
    (
      '71000000-0000-4000-8000-000000000001'::UUID,
      'Tech Fest',
      'College Fest',
      'A campus celebration of technology, creativity, and student innovation.',
      '/nnrg-campus-banner.png',
      'NNRG Campus',
      500,
      'individual'
    ),
    (
      '71000000-0000-4000-8000-000000000002'::UUID,
      'Code Mania',
      'Programming',
      'Solve programming challenges and demonstrate clear, efficient problem-solving.',
      '/event-heroes/future-lab.jpeg',
      'NNRG Campus',
      100,
      'individual'
    ),
    (
      '71000000-0000-4000-8000-000000000003'::UUID,
      'Quiz',
      'Technical Quiz',
      'Compete in a team quiz covering technology, computing, and general knowledge.',
      '/event-heroes/quiz.jpeg',
      'NNRG Campus',
      100,
      'exactly-two'
    ),
    (
      '71000000-0000-4000-8000-000000000004'::UUID,
      'Python Champs',
      'Programming',
      'Build Python solutions to practical programming problems.',
      '/event-heroes/future-lab.jpeg',
      'NNRG Campus',
      100,
      'individual'
    ),
    (
      '71000000-0000-4000-8000-000000000005'::UUID,
      'C King',
      'Programming',
      'Test your C programming fundamentals through timed coding challenges.',
      '/event-heroes/future-lab.jpeg',
      'NNRG Campus',
      100,
      'individual'
    ),
    (
      '71000000-0000-4000-8000-000000000006'::UUID,
      'Web Wizard',
      'Web Development',
      'Design and build a web experience that solves a clearly defined problem.',
      '/event-heroes/app-expo.jpeg',
      'NNRG Campus',
      100,
      'up-to-two'
    ),
    (
      '71000000-0000-4000-8000-000000000007'::UUID,
      'App Expo',
      'Innovation',
      'Present an application prototype and explain its value to users.',
      '/event-heroes/app-expo.jpeg',
      'NNRG Campus',
      100,
      'demo-team'
    ),
    (
      '71000000-0000-4000-8000-000000000008'::UUID,
      'Paper Presentation',
      'Research',
      'Present technical research and answer questions from the judging panel.',
      '/event-heroes/paper-presentation.jpeg',
      'NNRG Campus',
      100,
      'up-to-two'
    ),
    (
      '71000000-0000-4000-8000-000000000009'::UUID,
      'Cyber Hunt',
      'Cybersecurity',
      'Work through cybersecurity puzzles and explain your approach.',
      '/event-heroes/quiz.jpeg',
      'NNRG Campus',
      100,
      'two-or-three'
    ),
    (
      '71000000-0000-4000-8000-000000000010'::UUID,
      'Tech Treasure Hunt',
      'Problem Solving',
      'Follow technical clues and solve challenges with your team.',
      '/event-heroes/quiz.jpeg',
      'NNRG Campus',
      100,
      'two-or-three'
    )
)
INSERT INTO public.events AS existing_event (
  id,
  title,
  category,
  department_id,
  description,
  fee,
  event_date,
  venue,
  capacity,
  registration_deadline,
  poster_url,
  team_format,
  status
)
SELECT
  starter.id,
  starter.title,
  starter.category,
  department.id,
  starter.description,
  0,
  CURRENT_DATE + 90,
  starter.venue,
  starter.capacity,
  NOW() + INTERVAL '89 days',
  starter.poster_url,
  starter.team_format,
  'draft'
FROM starter_events AS starter
CROSS JOIN cse_department AS department
ON CONFLICT (id) DO UPDATE
SET poster_url = EXCLUDED.poster_url
WHERE existing_event.poster_url IS NULL
   OR existing_event.poster_url LIKE '/event-heroes/%'
   OR existing_event.poster_url = '/nnrg-campus-banner.png';
