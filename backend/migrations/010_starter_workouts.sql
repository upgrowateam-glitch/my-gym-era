-- Starter workout categories and 74 exercises with step-by-step descriptions.
-- Videos are optional so admins can attach a YouTube link or upload a video
-- to any workout whenever ready.

ALTER TABLE workout_videos
  ALTER COLUMN source DROP NOT NULL,
  ALTER COLUMN video_url DROP NOT NULL;

ALTER TABLE workout_videos DROP CONSTRAINT IF EXISTS workout_videos_source_check;
ALTER TABLE workout_videos ADD CONSTRAINT workout_videos_source_check
  CHECK (source IS NULL OR source IN ('upload', 'youtube'));

ALTER TABLE workout_videos DROP CONSTRAINT IF EXISTS workout_videos_video_pair_check;
ALTER TABLE workout_videos ADD CONSTRAINT workout_videos_video_pair_check
  CHECK ((source IS NULL AND video_url IS NULL) OR (source IS NOT NULL AND video_url IS NOT NULL));

-- Categories (skip any that already exist case-insensitively)
INSERT INTO workout_categories (name)
SELECT v.name
FROM (VALUES
  ('Weight'),
  ('Cardio'),
  ('HIIT'),
  ('Home Workout'),
  ('Mobility')
) AS v(name)
WHERE NOT EXISTS (
  SELECT 1 FROM workout_categories wc WHERE lower(wc.name) = lower(v.name)
);

-- Starter workouts (skip any title that already exists case-insensitively)
INSERT INTO workout_videos (
  category_id, title, description, source, video_url, thumbnail_url,
  difficulty, duration_minutes, body_parts, equipment
)
SELECT
  wc.id, w.title, w.description, NULL, NULL, NULL,
  w.difficulty, w.duration_minutes, w.body_parts, w.equipment
FROM (VALUES
  -- ── Cardio ─────────────────────────────────────────────────────────────────
  (
    'Cardio', 'Walking',
    'Stand tall with shoulders relaxed and eyes forward. Walk at a brisk, steady pace, landing softly from heel to toe while swinging your arms naturally at 90 degrees. Keep your core lightly engaged and breathe rhythmically throughout.',
    'beginner', 30, ARRAY['full_body', 'cardio']::text[], 'None'
  ),

  -- ── HIIT ───────────────────────────────────────────────────────────────────
  (
    'HIIT', 'Skaters',
    'Start in a slight athletic squat. Push off your right foot to leap laterally to the left, landing softly on your left foot while sweeping your right leg behind you. Immediately bound back to the right, swinging your arms across for momentum while keeping your chest lifted.',
    'intermediate', 10, ARRAY['legs', 'cardio']::text[], 'None'
  ),
  (
    'HIIT', 'Plank Jacks',
    'Begin in a high plank with hands stacked directly under your shoulders and body in a straight line. Brace your core, jump both feet out wide, then quickly jump them back together without letting your hips sag or pike upward.',
    'intermediate', 8, ARRAY['core', 'cardio']::text[], 'Mat'
  ),
  (
    'HIIT', 'Butt Kicks',
    'Stand tall with feet hip-width apart. Jog in place while rapidly snapping each heel up toward your glutes, keeping your thighs roughly vertical and pumping your arms at your sides. Stay light on the balls of your feet.',
    'beginner', 8, ARRAY['cardio', 'legs']::text[], 'None'
  ),
  (
    'HIIT', 'Bear Crawls',
    'Start on all fours with hands under shoulders, knees under hips, and shins hovering 2 inches off the floor. Crawl forward by stepping your right hand and left foot together, then left hand and right foot, keeping your back flat and hips low.',
    'intermediate', 10, ARRAY['full_body', 'core']::text[], 'None'
  ),
  (
    'HIIT', 'Sprint Intervals',
    'Warm up for 3–5 minutes first. Sprint at 85–95% effort for 20–30 seconds with tall posture, high knees, and strong arm drive, then recover with 60–90 seconds of walking or slow jogging. Repeat for the prescribed rounds.',
    'advanced', 15, ARRAY['cardio', 'legs']::text[], 'Track or treadmill'
  ),

  -- ── Home Workout ───────────────────────────────────────────────────────────
  (
    'Home Workout', 'Marching In Place',
    'Stand tall with feet hip-width apart and core braced. Lift one knee toward hip height while swinging the opposite arm forward, then place the foot down softly and alternate sides at a brisk, controlled rhythm.',
    'beginner', 10, ARRAY['cardio', 'full_body']::text[], 'None'
  ),
  (
    'Home Workout', 'Chair Squats',
    'Stand in front of a sturdy chair with feet shoulder-width apart. Push your hips back and bend your knees to lower slowly until your glutes lightly tap the chair without sitting down fully. Drive through your heels to stand tall.',
    'beginner', 10, ARRAY['legs', 'glutes']::text[], 'Chair'
  ),
  (
    'Home Workout', 'Wall Push-Ups',
    'Stand facing a wall about an arm''s length away and place palms flat on the wall at shoulder height and width. Keep your body in a straight line from head to heels, bend your elbows to bring your chest toward the wall, then press back to start.',
    'beginner', 8, ARRAY['chest', 'arms']::text[], 'Wall'
  ),
  (
    'Home Workout', 'Step Touches',
    'Stand with knees slightly soft. Step your right foot out to the side, tap your left foot next to it, then step left and tap right. Swing your arms naturally or add light punches to keep your heart rate elevated.',
    'beginner', 10, ARRAY['cardio', 'legs']::text[], 'None'
  ),
  (
    'Home Workout', 'Knee Raises',
    'Stand upright with hands on hips or lightly holding a chair for balance. Brace your core and drive one knee up toward waist height without rounding your lower back, pause briefly, lower with control, and alternate sides.',
    'beginner', 8, ARRAY['core', 'legs']::text[], 'None'
  ),
  (
    'Home Workout', 'Seated Arm Raises',
    'Sit tall near the front edge of a chair with feet flat on the floor and shoulders relaxed. Keeping elbows slightly soft, raise both arms smoothly overhead (or out to shoulder height), pause, and lower slowly with control.',
    'beginner', 8, ARRAY['shoulders']::text[], 'Chair'
  ),
  (
    'Home Workout', 'Standing Side Leg Raises',
    'Stand tall holding a wall or chair lightly for support. Keeping your toes pointing forward and torso upright, lift one straight leg out to the side until you feel your outer hip engage, pause, then lower slowly before switching sides.',
    'beginner', 8, ARRAY['legs', 'glutes']::text[], 'None'
  ),
  (
    'Home Workout', 'Beginner Plank',
    'Start on forearms and knees (or toes) with elbows directly under shoulders. Tuck your pelvis slightly, brace your abs and glutes, and hold a straight line from head to knees or heels without letting your lower back dip.',
    'beginner', 5, ARRAY['core']::text[], 'Mat'
  ),

  -- ── Mobility ───────────────────────────────────────────────────────────────
  (
    'Mobility', 'Hip Circles',
    'Stand with feet slightly wider than shoulder-width and hands on your hips. Slowly draw large, smooth circles with your hips in one direction while keeping your shoulders steady, then switch directions.',
    'beginner', 5, ARRAY['mobility']::text[], 'None'
  ),
  (
    'Mobility', 'Cat-Cow Stretch',
    'Start on all fours with wrists under shoulders and knees under hips. Inhale as you drop your belly, lift your chest, and gently arch your back (Cow). Exhale as you press the floor away, tuck your chin, and round your spine toward the ceiling (Cat).',
    'beginner', 5, ARRAY['mobility', 'back']::text[], 'Mat'
  ),
  (
    'Mobility', 'Shoulder Rolls',
    'Stand or sit tall with arms relaxed at your sides. Shrug your shoulders up toward your ears, roll them back by squeezing your shoulder blades together, and drop them down smoothly. Perform slow circles backward, then forward.',
    'beginner', 5, ARRAY['mobility', 'shoulders']::text[], 'None'
  ),
  (
    'Mobility', 'Arm Circles',
    'Stand tall with feet shoulder-width apart and extend both arms straight out to your sides at shoulder height. Make small, controlled forward circles, gradually widening them, then reverse direction.',
    'beginner', 5, ARRAY['mobility', 'shoulders']::text[], 'None'
  ),
  (
    'Mobility', 'World''s Greatest Stretch',
    'Step into a deep forward lunge with your right foot and place your left hand on the floor inside your foot. Drop your right elbow toward the instep, then rotate your torso and reach your right arm toward the ceiling, following your hand with your eyes. Switch sides.',
    'intermediate', 8, ARRAY['mobility', 'full_body']::text[], 'Mat'
  ),
  (
    'Mobility', 'Thoracic Rotations',
    'Start on all fours or lying on your side with knees bent at 90 degrees. Place one hand behind your head, rotate your elbow down toward the opposite arm, then open your chest upward toward the ceiling while keeping your hips steady.',
    'beginner', 6, ARRAY['mobility', 'back']::text[], 'Mat'
  ),
  (
    'Mobility', 'Ankle Circles',
    'Sit or stand while holding onto a support. Lift one foot slightly off the ground and slowly rotate your ankle in full, controlled circles clockwise and counterclockwise before switching feet.',
    'beginner', 5, ARRAY['mobility']::text[], 'None'
  ),
  (
    'Mobility', 'Foam Rolling',
    'Place the foam roller beneath the target muscle group (calves, quads, hamstrings, glutes, or upper back). Support your weight with your hands and opposite leg, roll slowly 1 inch per second, and pause 20–30 seconds on tender spots while breathing deeply. Avoid rolling directly over joints or the lower spine.',
    'beginner', 10, ARRAY['mobility', 'full_body']::text[], 'Foam roller'
  ),

  -- ── Weight: Chest ──────────────────────────────────────────────────────────
  (
    'Weight', 'Bench Press',
    'Lie flat on a bench with eyes under the bar, feet planted firmly, and shoulder blades pinched back. Grip the bar slightly wider than shoulder-width, unrack it over your chest, lower smoothly to mid-chest with elbows at roughly 45 degrees, then press back up to lockout.',
    'intermediate', 15, ARRAY['chest', 'arms']::text[], 'Barbell, flat bench'
  ),
  (
    'Weight', 'Incline Dumbbell Fly',
    'Set a bench to 30–45 degrees and hold dumbbells above your chest with palms facing each other and a slight bend in the elbows. Slowly open your arms wide until you feel a deep stretch across the upper chest, then squeeze your chest to bring the weights back together.',
    'intermediate', 10, ARRAY['chest']::text[], 'Dumbbells, incline bench'
  ),
  (
    'Weight', 'Flat Dumbbell Press',
    'Lie on a flat bench holding a dumbbell in each hand at chest level with palms facing forward and feet planted. Press the weights straight up until arms are extended without clanking them together, then lower slowly under control.',
    'beginner', 12, ARRAY['chest', 'arms']::text[], 'Dumbbells, flat bench'
  ),
  (
    'Weight', 'Chest Dips',
    'Grip parallel dip bars and support yourself with straight arms. Lean your torso forward slightly and bend your knees behind you. Lower until your upper arms are roughly parallel to the floor, keeping elbows flared slightly outward, then press back up by squeezing your chest.',
    'intermediate', 10, ARRAY['chest', 'arms']::text[], 'Dip bars'
  ),
  (
    'Weight', 'Decline Push-Ups',
    'Place your feet elevated on a bench or sturdy step and hands on the floor slightly wider than shoulder-width. Brace your core so your hips stay level, lower your chest toward the floor with elbows angled back at 45 degrees, and press firmly back up.',
    'intermediate', 10, ARRAY['chest', 'shoulders']::text[], 'Bench or step'
  ),
  (
    'Weight', 'Close-Grip Push-Ups',
    'Assume a high plank with hands placed directly under or slightly inside shoulder width. Keep your elbows tucked close to your ribs as you lower your chest toward the floor, then push back up to full extension.',
    'intermediate', 10, ARRAY['chest', 'arms']::text[], 'None'
  ),

  -- ── Weight: Shoulders ──────────────────────────────────────────────────────
  (
    'Weight', 'Lateral Raises',
    'Stand tall holding light-to-moderate dumbbells at your sides with a slight bend in your elbows. Raise both arms out to the sides until they reach shoulder height (thumbs slightly down or neutral), pause briefly, and lower slowly without swinging your torso.',
    'beginner', 10, ARRAY['shoulders']::text[], 'Dumbbells'
  ),
  (
    'Weight', 'Front Raises',
    'Stand with feet hip-width apart holding dumbbells in front of your thighs with palms facing down. Keeping your core tight and elbows slightly soft, lift one or both arms straight in front to shoulder level, then lower under control.',
    'beginner', 10, ARRAY['shoulders']::text[], 'Dumbbells'
  ),
  (
    'Weight', 'Rear Delt Fly',
    'Hinge forward at the hips until your torso is nearly parallel to the floor with a flat back, holding dumbbells beneath your chest. With slightly bent elbows, sweep your arms out wide to squeeze your rear shoulders and upper back, then lower slowly.',
    'intermediate', 10, ARRAY['shoulders', 'back']::text[], 'Dumbbells'
  ),
  (
    'Weight', 'Face Pulls',
    'Attach a rope to a cable pulley at upper-chest or face height. Grip both ends with thumbs pointing back, step back into a staggered stance, and pull the rope toward your forehead while flaring your elbows wide and squeezing your rear delts and mid-back.',
    'beginner', 10, ARRAY['shoulders', 'back']::text[], 'Cable machine, rope attachment'
  ),
  (
    'Weight', 'Upright Rows',
    'Stand holding a barbell or dumbbells in front of your thighs with an overhand grip. Pull the weight straight up along your body by leading with your elbows until upper arms reach shoulder height, pause, and lower slowly.',
    'intermediate', 10, ARRAY['shoulders']::text[], 'Barbell or dumbbells'
  ),
  (
    'Weight', 'Dumbbell Shrugs',
    'Stand tall holding heavy dumbbells at your sides with arms straight. Elevate your shoulders straight up toward your ears without rolling them, hold the peak contraction for a second, and lower all the way down.',
    'beginner', 8, ARRAY['shoulders', 'back']::text[], 'Dumbbells'
  ),
  (
    'Weight', 'Machine Shoulder Press',
    'Adjust the seat so the handles start at shoulder level. Plant your feet, keep your back against the pad, and press the handles overhead until arms are nearly locked out, then lower smoothly back to shoulder height.',
    'beginner', 10, ARRAY['shoulders', 'arms']::text[], 'Shoulder press machine'
  ),
  (
    'Weight', 'Cable Lateral Raise',
    'Set a cable pulley to the lowest setting and stand sideways to the machine, holding the handle in your far hand. Keep a slight elbow bend and raise your arm out to the side up to shoulder height, then lower slowly with constant tension.',
    'intermediate', 10, ARRAY['shoulders']::text[], 'Cable machine'
  ),

  -- ── Weight: Triceps (arms) ─────────────────────────────────────────────────
  (
    'Weight', 'Tricep Pushdown',
    'Stand facing a high cable pulley with a straight or angled bar gripped overhand. Tuck your elbows tightly to your sides and press the bar down until your arms are fully extended, squeeze your triceps, then return slowly to 90 degrees.',
    'beginner', 10, ARRAY['arms']::text[], 'Cable machine, bar attachment'
  ),
  (
    'Weight', 'Rope Pushdown',
    'Hold a rope attachment on a high pulley with palms facing each other and elbows pinned at your ribs. Push the rope downward and pull the ends apart slightly at the bottom for a strong tricep squeeze, then control the return.',
    'beginner', 10, ARRAY['arms']::text[], 'Cable machine, rope attachment'
  ),
  (
    'Weight', 'Skull Crushers',
    'Lie on a flat bench holding an EZ-bar or dumbbells straight above your shoulders. Keeping your upper arms stationary and angled slightly back, bend only at the elbows to lower the weight toward your forehead or just behind your head, then extend back up.',
    'intermediate', 10, ARRAY['arms']::text[], 'EZ-bar or dumbbells, bench'
  ),
  (
    'Weight', 'Overhead Tricep Extension',
    'Sit or stand holding one dumbbell with both hands overhead (thumbs wrapped around the handle). Keep elbows pointed forward and close to your head as you lower the weight behind your neck, then press back up to full extension.',
    'beginner', 10, ARRAY['arms']::text[], 'Dumbbell'
  ),
  (
    'Weight', 'Bench Dips',
    'Place your hands shoulder-width apart on the edge of a sturdy bench behind you, with legs extended or knees bent in front. Keep your back close to the bench as you lower until elbows reach about 90 degrees, then press back up.',
    'beginner', 8, ARRAY['arms', 'chest']::text[], 'Bench'
  ),
  (
    'Weight', 'Close-Grip Bench Press',
    'Lie on a flat bench and grip the barbell roughly shoulder-width apart. Lower the bar toward your lower chest while keeping your elbows tucked close to your torso, then drive straight back up using your triceps and chest.',
    'intermediate', 12, ARRAY['arms', 'chest']::text[], 'Barbell, flat bench'
  ),
  (
    'Weight', 'Dumbbell Kickbacks',
    'Hinge forward with a flat back (supporting one hand on a bench) and raise your working upper arm parallel to your torso. Extend your forearm straight back until the arm is locked out, squeeze the tricep, and lower slowly.',
    'beginner', 10, ARRAY['arms']::text[], 'Dumbbells, bench'
  ),
  (
    'Weight', 'Cable Overhead Extension',
    'Attach a rope to a low or mid cable pulley, face away from the machine, and step forward into a split stance with the rope behind your head. Keep elbows high and steady as you extend your arms forward and overhead, then return with control.',
    'intermediate', 10, ARRAY['arms']::text[], 'Cable machine, rope attachment'
  ),
  (
    'Weight', 'Diamond Push-Ups',
    'Start in a high plank with your hands together beneath your chest so thumbs and index fingers form a diamond shape. Keep your body rigid and elbows close as you lower your chest toward your hands, then press back up.',
    'intermediate', 10, ARRAY['arms', 'chest']::text[], 'None'
  ),
  (
    'Weight', 'Parallel Bar Dips',
    'Support yourself on parallel bars with torso upright to emphasize the triceps. Lower slowly by bending your elbows straight back until upper arms are parallel to the floor, then push up cleanly to lockout.',
    'intermediate', 10, ARRAY['arms', 'chest']::text[], 'Parallel dip bars'
  ),

  -- ── Weight: Biceps (arms) ──────────────────────────────────────────────────
  (
    'Weight', 'Dumbbell Bicep Curl',
    'Stand tall holding dumbbells at your sides with palms facing forward. Keeping your upper arms pinned by your ribs, curl the weights up toward your shoulders without swinging your hips, squeeze at the top, and lower slowly.',
    'beginner', 10, ARRAY['arms']::text[], 'Dumbbells'
  ),
  (
    'Weight', 'Barbell Curl',
    'Stand with feet shoulder-width apart and grip a barbell underhand at shoulder width. Brace your core, keep elbows locked at your sides, and curl the bar smoothly to upper-chest height before lowering under full control.',
    'beginner', 10, ARRAY['arms']::text[], 'Barbell'
  ),
  (
    'Weight', 'Hammer Curl',
    'Hold dumbbells at your sides with a neutral grip (palms facing your thighs). Keeping elbows stationary, curl the weights upward with thumbs pointing up, squeeze your biceps and forearms at the top, and lower slowly.',
    'beginner', 10, ARRAY['arms']::text[], 'Dumbbells'
  ),
  (
    'Weight', 'Concentration Curl',
    'Sit on a bench with legs spread, holding a dumbbell in one hand. Brace the back of that upper arm against your inner thigh, let the arm hang straight, then curl the dumbbell slowly toward your shoulder and lower completely.',
    'beginner', 10, ARRAY['arms']::text[], 'Dumbbell, bench'
  ),
  (
    'Weight', 'Preacher Curl',
    'Sit at a preacher bench with the backs of your upper arms resting flat against the angled pad. Grip an EZ-bar or dumbbell underhand, curl smoothly toward your shoulders without lifting your elbows off the pad, and lower slowly to a near stretch.',
    'intermediate', 10, ARRAY['arms']::text[], 'Preacher bench, EZ-bar or dumbbell'
  ),
  (
    'Weight', 'Cable Curl',
    'Stand facing a low cable pulley holding a straight or EZ bar underhand. Keep elbows tucked to your sides and curl the bar upward against steady cable tension, pausing at the top before lowering smoothly.',
    'beginner', 10, ARRAY['arms']::text[], 'Cable machine, bar attachment'
  ),
  (
    'Weight', 'Incline Dumbbell Curl',
    'Sit back on a bench inclined at 45–60 degrees with dumbbells hanging straight down behind your torso. Keep your upper arms vertical and still as you curl the weights upward, feeling a strong bicep stretch at the bottom of each rep.',
    'intermediate', 10, ARRAY['arms']::text[], 'Dumbbells, incline bench'
  ),
  (
    'Weight', 'EZ-Bar Curl',
    'Hold an EZ-bar on its angled inner or outer grips with palms angled upward. Keep your torso upright and elbows close to your ribs while curling the bar smoothly up and lowering under control.',
    'beginner', 10, ARRAY['arms']::text[], 'EZ-bar'
  ),
  (
    'Weight', 'Chin-Ups',
    'Hang from a pull-up bar with an underhand grip about shoulder-width apart. Engage your lats and biceps to pull your chest up until your chin clears the bar, pause briefly, then lower all the way down with control.',
    'advanced', 10, ARRAY['arms', 'back']::text[], 'Pull-up bar'
  ),

  -- ── Weight: Back ───────────────────────────────────────────────────────────
  (
    'Weight', 'Pull-Ups',
    'Grip a pull-up bar overhand slightly wider than shoulder-width. Start from a dead hang, pull your shoulder blades down and drive your elbows toward your ribs until your chin passes the bar, then lower slowly to full extension.',
    'advanced', 10, ARRAY['back', 'arms']::text[], 'Pull-up bar'
  ),
  (
    'Weight', 'Lat Pulldown',
    'Sit with thighs secured under the pad and grip the wide bar overhand. Lean back slightly, pull your shoulder blades down, and draw the bar smoothly to your upper chest, then extend your arms slowly back to the top.',
    'beginner', 12, ARRAY['back', 'arms']::text[], 'Lat pulldown machine'
  ),
  (
    'Weight', 'Barbell Row',
    'Stand with feet hip-width apart, hinge at the hips until your torso is at roughly 45 degrees with a flat back, and grip the barbell slightly wider than shoulders. Row the bar toward your lower ribs/navel by squeezing your back, then lower under control.',
    'intermediate', 12, ARRAY['back', 'arms']::text[], 'Barbell'
  ),
  (
    'Weight', 'Seated Cable Row',
    'Sit upright on the row bench with knees slightly bent and feet braced. Grip the handle with arms extended, pull it smoothly into your lower abdomen while keeping your chest tall and squeezing your shoulder blades together, then return slowly.',
    'beginner', 12, ARRAY['back', 'arms']::text[], 'Seated cable row machine'
  ),
  (
    'Weight', 'Deadlift',
    'Stand with midfoot under the barbell, feet hip-width apart. Hinge at the hips and bend knees to grip the bar just outside your shins. Brace your core, flatten your back, push the floor away with your legs, and extend hips and knees together to stand tall before hinging back down.',
    'advanced', 15, ARRAY['back', 'legs', 'glutes']::text[], 'Barbell'
  ),
  (
    'Weight', 'T-Bar Row',
    'Straddle the T-bar or landmine barbell, hinge forward with a flat back and knees bent, and grip the handles. Pull the weight toward your chest by driving your elbows back and squeezing your mid-back, then lower smoothly.',
    'intermediate', 12, ARRAY['back']::text[], 'T-bar row machine or landmine'
  ),
  (
    'Weight', 'One-Arm Dumbbell Row',
    'Place one knee and hand on a flat bench for support with your back flat and parallel to the floor. Hold a dumbbell in the opposite hand, pull it up toward your hip while keeping your elbow close, squeeze your lat, and lower fully.',
    'beginner', 12, ARRAY['back', 'arms']::text[], 'Dumbbell, flat bench'
  ),
  (
    'Weight', 'Hyperextensions',
    'Position your hips just above the pad of a 45-degree back extension bench with ankles anchored. Cross arms over your chest, hinge down at the hips with a flat spine, then squeeze your glutes and lower back to raise your torso into a straight line (avoid over-arching).',
    'beginner', 10, ARRAY['back', 'glutes']::text[], 'Hyperextension bench'
  ),
  (
    'Weight', 'Straight-Arm Pulldown',
    'Stand facing a high cable pulley with a straight bar held overhand at shoulder width. Hinge slightly forward and keep arms almost straight as you sweep the bar down in an arc to your thighs using your lats, then return slowly overhead.',
    'intermediate', 10, ARRAY['back']::text[], 'Cable machine, straight bar'
  ),

  -- ── Weight: Legs ───────────────────────────────────────────────────────────
  (
    'Weight', 'Barbell Squat',
    'Rest the barbell across your upper traps, step back with feet shoulder-width apart and toes slightly out. Brace your core, bend hips and knees together to descend until thighs are at least parallel to the floor, keeping knees aligned over toes, then drive up through your whole foot.',
    'intermediate', 15, ARRAY['legs', 'glutes']::text[], 'Barbell, squat rack'
  ),
  (
    'Weight', 'Leg Press',
    'Sit with your back and hips flat against the pad and place feet shoulder-width apart on the sled. Release the safeties, lower the platform smoothly until knees reach about 90 degrees without letting your lower back curl off the pad, then press back up without locking knees.',
    'beginner', 12, ARRAY['legs', 'glutes']::text[], 'Leg press machine'
  ),
  (
    'Weight', 'Walking Lunges',
    'Stand tall holding dumbbells at your sides or bodyweight. Take a controlled step forward and lower until both knees form roughly 90-degree angles with your back knee hovering near the floor. Push through your front heel to step forward into the next lunge.',
    'intermediate', 12, ARRAY['legs', 'glutes']::text[], 'Dumbbells or bodyweight'
  ),
  (
    'Weight', 'Romanian Deadlift (RDL)',
    'Stand tall holding a barbell or dumbbells in front of your thighs with knees softly unlocked. Push your hips straight back while keeping your spine neutral and weights close to your legs until you feel a deep hamstring stretch below the knees, then drive your hips forward to stand.',
    'intermediate', 12, ARRAY['legs', 'glutes', 'back']::text[], 'Barbell or dumbbells'
  ),
  (
    'Weight', 'Leg Extension',
    'Sit on the leg extension machine with knees aligned to the machine''s pivot and the pad resting just above your ankles. Extend both legs smoothly until straight, pause to squeeze your quads, and lower slowly.',
    'beginner', 10, ARRAY['legs']::text[], 'Leg extension machine'
  ),
  (
    'Weight', 'Leg Curl',
    'Lie or sit on the leg curl machine with the roller pad positioned behind your lower calves. Keep your hips pressed into the bench as you curl your heels toward your glutes, squeeze your hamstrings, and return under control.',
    'beginner', 10, ARRAY['legs']::text[], 'Leg curl machine'
  ),
  (
    'Weight', 'Bulgarian Split Squat',
    'Stand two feet in front of a bench and place the top of one foot behind you on the bench. Holding dumbbells or bodyweight, lower your hips straight down until your front thigh is parallel to the floor, then drive through your front heel to stand.',
    'intermediate', 12, ARRAY['legs', 'glutes']::text[], 'Bench, dumbbells optional'
  ),
  (
    'Weight', 'Calf Raises',
    'Stand with the balls of your feet on the edge of a step or calf machine and heels hanging off. Lower your heels for a full stretch, then press up onto your tiptoes as high as possible, pause at the top, and repeat slowly.',
    'beginner', 8, ARRAY['legs']::text[], 'Step or calf machine'
  ),
  (
    'Weight', 'Goblet Squat',
    'Hold one dumbbell or kettlebell vertically against your upper chest with elbows tucked down. Stand with feet slightly wider than shoulder-width, sit down between your knees while keeping your chest tall, then press back up through your heels.',
    'beginner', 12, ARRAY['legs', 'glutes']::text[], 'Dumbbell or kettlebell'
  ),
  (
    'Weight', 'Hip Thrust',
    'Rest your upper back against a bench with knees bent and feet flat on the floor, placing a padded barbell or dumbbell across your hip crease. Tuck your chin, drive through your heels to lift your hips until torso and thighs are parallel to the floor, squeeze your glutes hard at the top, and lower with control.',
    'intermediate', 12, ARRAY['glutes', 'legs']::text[], 'Bench, barbell or dumbbell'
  )
) AS w(category, title, description, difficulty, duration_minutes, body_parts, equipment)
JOIN workout_categories wc ON lower(wc.name) = lower(w.category)
WHERE NOT EXISTS (
  SELECT 1 FROM workout_videos existing WHERE lower(existing.title) = lower(w.title)
);
