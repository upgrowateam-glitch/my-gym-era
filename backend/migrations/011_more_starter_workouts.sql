-- Second batch of starter workouts and the Bodyweight category, each with a
-- step-by-step "How to do it" description. Videos stay optional so admins can
-- attach a YouTube link or upload a video at any time.

INSERT INTO workout_categories (name)
SELECT v.name
FROM (VALUES
  ('Bodyweight'),
  ('Weight'),
  ('Cardio'),
  ('HIIT'),
  ('Mobility')
) AS v(name)
WHERE NOT EXISTS (
  SELECT 1 FROM workout_categories wc WHERE lower(wc.name) = lower(v.name)
);

INSERT INTO workout_videos (
  category_id, title, description, source, video_url, thumbnail_url,
  difficulty, duration_minutes, body_parts, equipment
)
SELECT
  wc.id, w.title, w.description, NULL, NULL, NULL,
  w.difficulty, w.duration_minutes, w.body_parts, w.equipment
FROM (VALUES
  -- ── Core & Bodyweight ──────────────────────────────────────────────────────
  (
    'Bodyweight', 'Plank',
    'Set up on your forearms with elbows directly under shoulders and toes tucked on the floor. Squeeze your glutes and brace your abs so your body forms a straight line from head to heels. Hold without letting your hips sag or hike up, breathing steadily.',
    'beginner', 5, ARRAY['core']::text[], 'Mat'
  ),
  (
    'Bodyweight', 'Crunches',
    'Lie on your back with knees bent, feet flat on the floor, and fingertips resting lightly behind your ears or across your chest. Exhale as you curl your shoulder blades off the mat by contracting your abs without pulling on your neck, pause briefly, and lower with control.',
    'beginner', 8, ARRAY['core']::text[], 'Mat'
  ),
  (
    'Bodyweight', 'Bicycle Crunches',
    'Lie flat with knees bent in tabletop position and hands lightly behind your head. Lift your shoulder blades off the floor, extend one leg straight out while rotating your opposite elbow toward the bent knee, then switch sides in a smooth, controlled pedaling motion.',
    'intermediate', 8, ARRAY['core']::text[], 'Mat'
  ),
  (
    'Weight', 'Hanging Leg Raises',
    'Hang from a pull-up bar with an overhand grip and straight arms. Brace your core to stop swinging, then lift your straight legs (or tucked knees) up until thighs reach at least parallel to the floor, curling your pelvis slightly at the top before lowering slowly.',
    'advanced', 10, ARRAY['core']::text[], 'Pull-up bar'
  ),
  (
    'Bodyweight', 'Russian Twists',
    'Sit on the mat with knees bent, lean your torso back about 45 degrees with a tall spine, and lift your feet slightly (or keep heels down for support). Clasp your hands or hold a weight in front of your chest and rotate your torso smoothly from side to side.',
    'intermediate', 8, ARRAY['core']::text[], 'Mat'
  ),
  (
    'Bodyweight', 'Mountain Climbers',
    'Start in a strong high plank with hands under shoulders and body straight. Drive one knee rapidly toward your chest, then switch legs in a running motion while keeping your hips low, shoulders stacked over wrists, and core tight.',
    'intermediate', 8, ARRAY['core', 'full_body', 'cardio']::text[], 'Mat'
  ),
  (
    'Bodyweight', 'Leg Raises',
    'Lie flat on your back with legs straight and hands at your sides or tucked slightly under your glutes for lower-back support. Press your lower back into the mat, raise both legs together to 90 degrees, then lower them slowly without letting your heels touch the floor or your back arch.',
    'intermediate', 8, ARRAY['core']::text[], 'Mat'
  ),
  (
    'Bodyweight', 'Dead Bug',
    'Lie on your back with arms reaching straight toward the ceiling and knees bent at 90 degrees over your hips. Press your lower back firmly into the floor, slowly extend your right arm overhead and left leg straight out just above the floor, return, and alternate sides.',
    'beginner', 8, ARRAY['core']::text[], 'Mat'
  ),
  (
    'Bodyweight', 'Side Plank',
    'Lie on one side with your forearm flat on the floor and elbow directly under your shoulder, feet stacked or staggered. Lift your hips until your body forms a straight line from head to ankles, brace your obliques, hold, and repeat on the other side.',
    'beginner', 6, ARRAY['core']::text[], 'Mat'
  ),
  (
    'Weight', 'Cable Crunch',
    'Kneel below a high cable pulley holding a rope attachment on either side of your head or upper chest. Keep your hips stationary and flex your spine forward, curling your ribs down toward your pelvis to squeeze your abs, then return slowly with control.',
    'intermediate', 10, ARRAY['core']::text[], 'Cable machine, rope attachment'
  ),
  (
    'Bodyweight', 'Push-Ups',
    'Start in a high plank with hands slightly wider than shoulder-width and body rigid from head to heels. Lower your chest toward the floor with elbows angled back around 45 degrees, pause briefly, and press back up to full arm extension.',
    'beginner', 10, ARRAY['chest', 'arms', 'shoulders']::text[], 'None'
  ),
  (
    'Bodyweight', 'Bodyweight Squats',
    'Stand with feet shoulder-width apart and toes slightly turned out. Push your hips back and bend your knees to lower until your thighs are parallel to the floor while keeping your chest lifted and heels planted, then drive up to stand.',
    'beginner', 10, ARRAY['legs', 'glutes']::text[], 'None'
  ),
  (
    'Bodyweight', 'Lunges',
    'Stand tall with feet hip-width apart. Step one foot forward and lower your hips until both knees bend to about 90 degrees, keeping your front knee tracked over your midfoot and torso upright. Push off your front foot to return to standing and alternate legs.',
    'beginner', 10, ARRAY['legs', 'glutes']::text[], 'None'
  ),
  (
    'Bodyweight', 'Glute Bridges',
    'Lie on your back with knees bent, feet hip-width apart flat on the floor, and arms at your sides. Drive through your heels and squeeze your glutes to lift your hips until your body forms a straight line from shoulders to knees, pause at the top, and lower slowly.',
    'beginner', 8, ARRAY['glutes', 'legs']::text[], 'Mat'
  ),
  (
    'Bodyweight', 'Pike Push-Ups',
    'Start in a downward-dog inverted V position with hips high, hands shoulder-width apart, and legs straight or softly bent. Bend your elbows to lower the top of your head smoothly toward the floor between your hands, then press back up through your shoulders.',
    'intermediate', 10, ARRAY['shoulders', 'arms']::text[], 'None'
  ),

  -- ── HIIT ───────────────────────────────────────────────────────────────────
  (
    'HIIT', 'Burpees',
    'Stand tall, drop into a squat, and place your hands on the floor. Jump your feet back into a high plank (optionally perform a push-up), jump your feet back to your hands, and explode straight up into a jump with arms overhead. Land softly and repeat.',
    'intermediate', 10, ARRAY['full_body', 'cardio']::text[], 'None'
  ),
  (
    'HIIT', 'Jump Squats',
    'Lower into a bodyweight squat with chest up and weight balanced over midfoot. Explode upward off the floor into a vertical jump, swinging your arms for power, then land softly with bent knees directly into the next squat.',
    'intermediate', 8, ARRAY['legs', 'glutes', 'cardio']::text[], 'None'
  ),
  (
    'HIIT', 'High Knees',
    'Stand tall with feet hip-width apart. Run in place by rapidly driving your knees up toward hip height one after the other while pumping your arms fast and staying light on the balls of your feet.',
    'beginner', 8, ARRAY['cardio', 'legs']::text[], 'None'
  ),
  (
    'HIIT', 'Jumping Jacks',
    'Stand upright with feet together and arms at your sides. Jump both feet out wide while swinging your arms overhead until hands nearly touch, then jump back to the starting position at a brisk, steady pace.',
    'beginner', 8, ARRAY['full_body', 'cardio']::text[], 'None'
  ),

  -- ── Cardio ─────────────────────────────────────────────────────────────────
  (
    'Cardio', 'Walking Recovery',
    'Walk at an easy, relaxed pace after intense training or between hard intervals. Keep your shoulders loose, swing your arms gently, and take slow, deep breaths in through your nose and out through your mouth to bring your heart rate down smoothly.',
    'beginner', 15, ARRAY['full_body', 'cardio', 'mobility']::text[], 'None'
  ),
  (
    'Cardio', 'Treadmill',
    'Step onto the treadmill belt, clip the safety key, and begin with a 2–3 minute warm-up walk before increasing to your target walking, jogging, or running speed. Stand tall with relaxed shoulders, look forward, and land lightly beneath your center of mass.',
    'beginner', 25, ARRAY['cardio', 'legs']::text[], 'Treadmill'
  ),
  (
    'Cardio', 'StairMaster',
    'Step onto the stair climber with an upright posture and only rest your fingertips lightly on the side rails for balance—avoid leaning your bodyweight onto your arms. Take full, steady steps pressing through your whole foot to engage quads and glutes.',
    'intermediate', 20, ARRAY['cardio', 'legs', 'glutes']::text[], 'StairMaster'
  ),
  (
    'Cardio', 'Stationary Bike / Cycling',
    'Adjust the seat so your knee has a slight 15–20 degree bend at the bottom of the pedal stroke. Keep your chest open, shoulders relaxed, and pedal smoothly in full circles at your prescribed resistance and cadence.',
    'beginner', 25, ARRAY['cardio', 'legs']::text[], 'Stationary bike'
  ),
  (
    'Cardio', 'Elliptical Machine',
    'Step onto the pedals, grip the moving handles with an upright posture, and push/pull smoothly with both arms and legs. Keep your heels flat on the pedals and maintain a steady cadence at moderate resistance.',
    'beginner', 25, ARRAY['cardio', 'full_body']::text[], 'Elliptical machine'
  ),
  (
    'Cardio', 'Rowing Machine',
    'Strap your feet securely and grip the handle overhand. Begin each stroke by driving hard through your legs first, then leaning back slightly and pulling the handle to your lower ribs. Reverse smoothly: extend arms, hinge forward, then bend knees back to the catch.',
    'intermediate', 20, ARRAY['cardio', 'full_body', 'back']::text[], 'Rowing machine'
  ),
  (
    'Cardio', 'Assault Bike / Air Bike',
    'Set the seat height so your knee stays slightly bent at the bottom of the stroke. Push and pull the handles powerfully while driving hard through the pedals, maintaining tall posture and controlled breathing across intervals or steady work.',
    'intermediate', 15, ARRAY['cardio', 'full_body']::text[], 'Air bike'
  ),
  (
    'Cardio', 'Incline Treadmill Walking',
    'Set the treadmill incline between 6% and 12% and choose a brisk, sustainable walking speed without holding onto the console. Keep a slight forward lean from the ankles, drive through your glutes and calves, and maintain rhythmic breathing.',
    'beginner', 25, ARRAY['cardio', 'legs', 'glutes']::text[], 'Treadmill'
  ),
  (
    'Cardio', 'Spin Bike',
    'Adjust seat height to hip level and handlebar height for comfort. Alternate between seated flats and standing climbs or sprints by turning the resistance knob, keeping your core engaged and knees tracking straight over the pedals.',
    'intermediate', 30, ARRAY['cardio', 'legs']::text[], 'Spin bike'
  ),

  -- ── Mobility & Flexibility ─────────────────────────────────────────────────
  (
    'Mobility', 'Standing Hamstring Stretch',
    'Stand tall and extend one heel forward on the floor (or a low step) with toes pulled back toward your shin. Keeping your back flat and hips square, hinge gently forward from the hips until you feel a comfortable stretch along the back of the thigh, then hold and switch sides.',
    'beginner', 5, ARRAY['mobility', 'legs']::text[], 'None'
  ),
  (
    'Mobility', 'Quad Stretch',
    'Stand near a wall or chair for balance. Bend one knee and hold your ankle behind you, pulling your heel gently toward your glute while keeping both knees close together and tucking your pelvis slightly forward. Hold for 20–30 seconds per side.',
    'beginner', 5, ARRAY['mobility', 'legs']::text[], 'None'
  ),
  (
    'Mobility', 'Child''s Pose',
    'Kneel on a mat with big toes touching and knees separated comfortably wide. Sit your hips back toward your heels and reach both arms straight out in front on the floor, resting your forehead down and breathing deeply into your back and ribs.',
    'beginner', 5, ARRAY['mobility', 'back']::text[], 'Mat'
  ),
  (
    'Mobility', 'Cobra Stretch',
    'Lie face down on a mat with hands placed under your shoulders and tops of your feet flat. Press gently through your palms to lift your chest off the floor while keeping your hips grounded and shoulders drawn away from your ears, feeling a mild stretch through the abs and front torso.',
    'beginner', 5, ARRAY['mobility', 'back', 'core']::text[], 'Mat'
  ),
  (
    'Mobility', 'Shoulder Stretch',
    'Stand or sit tall and bring one straight arm across your chest. Use your opposite forearm to hug it gently closer to your body while keeping the stretched shoulder relaxed down away from your ear. Hold 20–30 seconds and switch sides.',
    'beginner', 5, ARRAY['mobility', 'shoulders']::text[], 'None'
  ),
  (
    'Mobility', 'Chest Stretch',
    'Stand beside a doorway or upright rack and place your forearm flat against the frame with elbow at shoulder height. Gently step forward and rotate your torso slightly away until you feel a smooth stretch across your chest and front shoulder. Switch sides.',
    'beginner', 5, ARRAY['mobility', 'chest']::text[], 'Wall or doorway'
  ),
  (
    'Mobility', 'Seated Forward Fold',
    'Sit tall on a mat with both legs extended straight in front of you and toes pointing up. Inhale to lengthen your spine, then exhale and hinge forward from the hips reaching toward your shins, ankles, or feet without forcing or rounding sharply.',
    'beginner', 5, ARRAY['mobility', 'legs', 'back']::text[], 'Mat'
  ),
  (
    'Mobility', 'Deep Breathing Exercise',
    'Sit comfortably or lie flat on your back with one hand on your chest and one on your belly. Inhale slowly through your nose for 4 seconds letting your belly rise, pause gently for 2 seconds, and exhale softly through your mouth for 6 seconds to relax your nervous system.',
    'beginner', 5, ARRAY['mobility', 'full_body']::text[], 'Mat'
  ),

  -- ── Weight: Chest, Shoulders, Arms, Back, Legs ─────────────────────────────
  (
    'Weight', 'Smith Machine Bench Press',
    'Center a flat bench under the Smith machine bar so the bar lowers across mid-chest. Unhook the bar with palms wider than shoulder-width, pinch your shoulder blades back, lower smoothly to your chest with elbows at 45 degrees, and press up to lockout before re-hooking.',
    'beginner', 12, ARRAY['chest', 'arms']::text[], 'Smith machine, flat bench'
  ),
  (
    'Weight', 'Single-Arm Cable Fly',
    'Set a cable pulley to chest height and stand sideways/slightly forward in a staggered stance holding the D-handle with one hand. Keeping a soft elbow bend, sweep your arm in a smooth arc across the midline of your chest, squeeze hard, and return under control.',
    'intermediate', 10, ARRAY['chest']::text[], 'Cable machine'
  ),
  (
    'Weight', 'Incline Dumbbell Press',
    'Set an incline bench to 30–45 degrees, plant your feet firmly, and hold dumbbells at shoulder level with palms forward. Press both dumbbells straight up until arms are nearly locked out without banging them together, then lower slowly to chest level.',
    'beginner', 12, ARRAY['chest', 'shoulders', 'arms']::text[], 'Dumbbells, incline bench'
  ),
  (
    'Weight', 'Barbell Flat Bench Press',
    'Lie on a flat bench with eyes beneath the barbell, feet planted, and upper back tight against the pad. Grip the bar slightly wider than shoulder width, unrack over your chest, lower smoothly to mid-chest under control, and drive straight back up.',
    'intermediate', 15, ARRAY['chest', 'arms']::text[], 'Barbell, flat bench'
  ),
  (
    'Weight', 'Cable Crossover',
    'Stand centered between two high cable pulleys, hold one handle in each hand, and step forward into a staggered stance with a slight torso lean. With softly bent elbows, bring your hands together in a wide hug-like arc in front of your lower chest, squeeze, and open slowly.',
    'intermediate', 10, ARRAY['chest']::text[], 'Cable crossover machine'
  ),
  (
    'Weight', 'Shoulder Press',
    'Sit or stand tall holding dumbbells or a barbell just outside shoulder width at collarbone level with core braced. Press the weight straight overhead until arms are extended without arching your lower back, then lower smoothly back to shoulder height.',
    'beginner', 12, ARRAY['shoulders', 'arms']::text[], 'Dumbbells or barbell'
  ),
  (
    'Weight', 'Arnold Press',
    'Sit upright holding dumbbells in front of your upper chest with palms facing toward you and elbows tucked in front. As you press overhead, smoothly rotate your wrists so palms face forward at the top, then reverse the rotation as you lower back down.',
    'intermediate', 10, ARRAY['shoulders', 'arms']::text[], 'Dumbbells, bench'
  ),
  (
    'Weight', 'Cable Rope Front Raise',
    'Attach a rope to a low cable pulley, face away from the machine with the cable running between your legs, and grip both ends. Keeping arms nearly straight and torso steady, raise the rope forward to shoulder height, pause, and lower with control.',
    'intermediate', 10, ARRAY['shoulders']::text[], 'Cable machine, rope attachment'
  ),
  (
    'Weight', 'Dumbbell Skull Crushers',
    'Lie flat on a bench holding two dumbbells straight above your shoulders with palms facing each other. Keep your upper arms vertical and stationary as you bend your elbows to lower the dumbbells beside your ears/temples, then extend back to the top.',
    'intermediate', 10, ARRAY['arms']::text[], 'Dumbbells, flat bench'
  ),
  (
    'Weight', 'Cable Rope Pushdown',
    'Attach a rope to a high cable pulley and grip both ends with elbows pinned tightly to your sides. Push the rope downward until arms are straight, flaring the ends slightly apart at the bottom to contract your triceps, then control the return.',
    'beginner', 10, ARRAY['arms']::text[], 'Cable machine, rope attachment'
  ),
  (
    'Weight', 'Bent-Over Row',
    'Stand with feet hip-width apart, hinge at the hips with a flat spine and slight knee bend, holding a barbell or dumbbells. Pull the weights toward your lower ribs by driving your elbows back and squeezing your shoulder blades together, then lower smoothly.',
    'intermediate', 12, ARRAY['back', 'arms']::text[], 'Barbell or dumbbells'
  ),
  (
    'Weight', 'Lat Pulldown Single Arm',
    'Attach a single D-handle to a high cable pulley and sit or kneel facing it. Grab the handle with one hand, keep your torso tall, and pull your elbow down toward your hip while rotating your palm toward you at the bottom, then reach all the way up to stretch your lat.',
    'intermediate', 10, ARRAY['back', 'arms']::text[], 'Cable machine, D-handle'
  ),
  (
    'Weight', 'Adduction',
    'Sit on the hip adduction machine with pads positioned against your inner thighs and back flat against the seat. Brace your core and squeeze your legs smoothly together against the pads, pause briefly at full contraction, and return slowly.',
    'beginner', 10, ARRAY['legs']::text[], 'Hip adduction machine'
  ),
  (
    'Weight', 'Abduction',
    'Sit upright on the hip abduction machine with pads resting against your outer knees/thighs. Press your legs outward smoothly using your glutes and outer hips, hold for a beat at the widest point, and control the return.',
    'beginner', 10, ARRAY['legs', 'glutes']::text[], 'Hip abduction machine'
  ),
  (
    'Weight', 'Stiff-Leg Deadlift',
    'Hold a barbell or dumbbells in front of your thighs with knees almost straight (a tiny micro-bend, never locked hard). Keep your spine flat as you hinge at the hips and lower the weight along your shins until you feel a deep hamstring stretch, then drive hips forward to stand.',
    'intermediate', 12, ARRAY['legs', 'glutes', 'back']::text[], 'Barbell or dumbbells'
  ),
  (
    'Weight', 'Sumo Squat',
    'Stand with feet significantly wider than shoulder-width and toes turned out at roughly 45 degrees, holding a dumbbell or kettlebell between your legs (or a barbell on your back). Sit straight down while pushing your knees out over your toes until thighs are parallel, then drive up through your heels.',
    'beginner', 12, ARRAY['legs', 'glutes']::text[], 'Dumbbell, kettlebell or barbell'
  )
) AS w(category, title, description, difficulty, duration_minutes, body_parts, equipment)
JOIN workout_categories wc ON lower(wc.name) = lower(w.category)
WHERE NOT EXISTS (
  SELECT 1 FROM workout_videos existing WHERE lower(existing.title) = lower(w.title)
);
