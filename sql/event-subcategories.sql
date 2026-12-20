-- One-off: renames Season 51's events and sorts them into subcategories.
-- Doesn't touch point values or logged events. Run part 1, deploy the version
-- of the app that uses subcategories, then run part 2 straight after.

-- ---------------------------------------------------------------- part 1
alter table event_types add column if not exists subcategory text not null default '';
alter table event_types add column if not exists split_from uuid references event_types(id);
alter table event_types add constraint event_types_category_subcategory_name_key
  unique (category, subcategory, name);

-- ---------------------------------------------------------------- part 2
alter table event_types drop constraint event_types_category_name_key;

create or replace view weekly_winner_points with (security_invoker = on) as
select wwp.user_id, won.episode_id, sum(2 * esl.survivors_left) as points, wwp.game_id
from (
  select distinct on (ep.season_id) ep.season_id, ev.episode_id, ev.survivor_id
  from events ev
  join event_types et on et.id = ev.event_type_id
  join episodes ep on ep.id = ev.episode_id
  where et.subcategory = 'Finale' and et.name = 'Wins'
  order by ep.season_id, ev.created_at desc
) won
join episodes pe on pe.season_id = won.season_id
join weekly_winner_picks wwp on wwp.episode_id = pe.id and wwp.survivor_id = won.survivor_id
join episode_survivors_left esl on esl.episode_id = pe.id
group by wwp.user_id, won.episode_id, wwp.game_id;

update event_types t set category = m.category, subcategory = m.subcategory, name = m.name
from (values
  ('Trips or Falls', 'Actions & Reactions', 'Basic Actions', 'Trips or Falls'),
  ('Gets Drunk or Tipsy', 'Actions & Reactions', 'Basic Actions', 'Gets Drunk or Tipsy'),
  ('Perfect Dive', 'Actions & Reactions', 'Basic Actions', 'Perfect Dive'),
  ('Makes Fire', 'Actions & Reactions', 'Camp Life', 'Makes Fire'),
  ('Catches Animal or Sea Life', 'Actions & Reactions', 'Camp Life', 'Catches Living Thing'),
  ('Climbs Tree', 'Actions & Reactions', 'Camp Life', 'Climbs Tree'),
  ('Leads Yoga or Activity', 'Actions & Reactions', 'Camp Life', 'Leads Yoga or Activity'),
  ('Cries', 'Actions & Reactions', 'Reactions', 'Cries'),
  ('Swears', 'Actions & Reactions', 'Reactions', 'Swears'),
  ('Rolls Eyes', 'Actions & Reactions', 'Reactions', 'Rolls Eyes'),
  ('Has a (Liz style) Meltdown', 'Actions & Reactions', 'Reactions', '(Liz style) Meltdown'),

  ('Mentions Episode Title', 'Said on Camera', '', 'Episode Title'),
  ('Uses Gen Z or Gen Alpha Language', 'Said on Camera', '', 'Gen Alpha Slang'),
  ('Mentions Anxiety', 'Said on Camera', '', 'Mentions Anxiety'),
  ('Reads Tree Mail', 'Said on Camera', '', 'Reads Tree Mail'),
  ('Mentions Alliance Name', 'Said on Camera', 'Mentions Game', 'Alliance Name'),
  ('Mentions Occupation', 'Said on Camera', 'Mentions Identity', 'Occupation'),
  ('Mentions Religion & Survivor gods', 'Said on Camera', 'Mentions Identity', 'Religion'),
  ('Mentions Astrology', 'Said on Camera', 'Mentions Identity', 'Astrology'),
  ('Mentions Family or Partner', 'Said on Camera', 'Mentions Person', 'Family or Partner'),
  ('Mentions Previous Survivor', 'Said on Camera', 'Mentions Person', 'Previous Survivor'),
  ('Mentions Rival or Annoyance with Rival', 'Said on Camera', 'Mentions Person', 'Rival'),
  ('Mentions Line in the Sand', 'Said on Camera', 'Survivorism', 'Line in the Sand'),
  ('Mentions Music to my Ears', 'Said on Camera', 'Survivorism', 'Music to My Ears'),
  ('Mentions Target on my back', 'Said on Camera', 'Survivorism', 'Target on my Back'),

  ('Chosen for Reward', 'Challenges', '', 'Chosen for Reward'),
  ('Sits Out', 'Challenges', '', 'Sits Out'),
  ('Team Challenge - Hero(es)', 'Challenges', '', 'Hero(es) of the Challenge'),
  ('Team Challenge - Win', 'Challenges', 'Wins Challenge', 'Team'),
  ('Individual Challenge - Win', 'Challenges', 'Wins Challenge', 'Individual'),
  ('Firemaking Challenge - Win', 'Challenges', 'Wins Challenge', 'Firemaking'),

  ('Is Impressed', 'Jeff', 'Vocal', 'Is Impressed'),
  ('Heckles or Berates Them', 'Jeff', 'Vocal', 'Heckles or Berates'),
  ('Touches their Shoulders', 'Jeff', 'Action', 'Touches their Shoulder'),
  ('Hugs Them', 'Jeff', 'Action', 'Hugs Them'),
  ('Jeffism - "Permanent Uncertainty"', 'Jeff', 'Jeffism', '"Permanent uncertainty"'),
  ('Jeffism - "Dig Deep"', 'Jeff', 'Jeffism', '"Dig deep"'),
  ('Jeffism - "All the Fixins"', 'Jeff', 'Jeffism', '"All the fixins"'),
  ('Jeffism - "That''s How You Do It"', 'Jeff', 'Jeffism', '"That''s how you do it"'),
  ('Jeffism - "This is why you never give up on survivor"', 'Jeff', 'Jeffism', '"This is why you never give up"'),
  ('Jeffism - "Otherwise Known as the Losers"', 'Jeff', 'Jeffism', '"Otherwise known as the losers"'),

  ('Shares Knowledge', 'Advantages', '', 'Shares Information'),
  ('Finds Advantage Clue', 'Advantages', '', 'Finds Clue'),
  ('Helps to Obtain Advantage', 'Advantages', '', 'Helps to Obtain Advantage'),
  ('Creates Fake Advantage', 'Advantages', '', 'Creates Fake'),
  ('Advantage Play Successful', 'Advantages', 'Played', 'Successfully'),
  ('Advantage Given to/Used for Someone Else', 'Advantages', 'Played', 'For Someone Else'),
  ('Beware Advantage - Accepts', 'Advantages', 'Beware Advantage', 'Accepts'),
  ('Beware Advantage - Completes', 'Advantages', 'Beware Advantage', 'Completes'),
  ('Beware Advantage - Finds', 'Advantages', 'Beware Advantage', 'Finds'),

  ('Journey or Exile', 'Game Event', 'Gameplay', 'Journey or Exile'),
  ('Treated for Medical', 'Game Event', 'Gameplay', 'Treated for Medical'),
  ('Flips Mr. Beast Coin', 'Game Event', 'Gameplay', 'Flips Mr. Beast Coin'),
  ('Loses their vote', 'Game Event', 'Gameplay', 'Loses their Vote'),
  ('Applause while Voted Out', 'Game Event', 'Tribal', 'Applause When Voted Out'),
  ('Gives Away Immunity Necklace', 'Game Event', 'Tribal', 'Gives Away Immunity Necklace'),
  ('Eliminated - Voted Out', 'Game Event', 'Eliminated', 'Voted Out'),
  ('Eliminated - Quits the Game', 'Game Event', 'Eliminated', 'Quits'),
  ('Eliminated - Medical', 'Game Event', 'Eliminated', 'Medical'),
  ('Finale - Makes Final 3', 'Game Event', 'Finale', 'Final Tribal'),
  ('Finale - Wins the Game', 'Game Event', 'Finale', 'Wins'),

  ('Wardrobe Malfunction', 'Camera & Editing', 'Camera', 'Wardrobe Malfunction'),
  ('Edit - Special Editing', 'Camera & Editing', 'Edit', 'Special Editing'),
  ('Edit - Sob Story', 'Camera & Editing', 'Edit', 'Sob Story'),
  ('Edit - Everyone Annoyed at Them', 'Camera & Editing', 'Edit', 'Everyone Annoyed at Them'),

  -- Split in two below. Retired under their old names, since there's no
  -- record of which half each logged one was.
  ('Sing or Dance', 'Actions & Reactions', '', 'Sing or Dance'),
  ('Pukes/Diarrhea', 'Actions & Reactions', '', 'Pukes/Diarrhea'),
  ('Mentions Resume or My Game', 'Said on Camera', '', 'Mentions Resume or My Game'),
  ('Mentions Race / Sexual Orientation', 'Said on Camera', '', 'Mentions Race / Sexual Orientation')
) as m (old_name, category, subcategory, name)
where t.name = m.old_name and t.subcategory = '';

update event_types
set subcategory = substring(name from ' - (Obtains|Uses)$'),
    name = regexp_replace(name, ' - (Obtains|Uses)$', '')
where category = 'Advantages' and name ~ ' - (Obtains|Uses)$';

insert into event_types (category, subcategory, name, point_value, split_from)
select old.category, m.subcategory, m.name, old.point_value, old.id
from (values
  ('Sing or Dance', 'Basic Actions', 'Sings'),
  ('Sing or Dance', 'Basic Actions', 'Dances'),
  ('Pukes/Diarrhea', 'Basic Actions', 'Pukes'),
  ('Pukes/Diarrhea', 'Basic Actions', 'Has Diarrhea'),
  ('Mentions Resume or My Game', 'Mentions Game', 'Resume'),
  ('Mentions Resume or My Game', 'Mentions Game', 'My Game'),
  ('Mentions Race / Sexual Orientation', 'Mentions Identity', 'Race'),
  ('Mentions Race / Sexual Orientation', 'Mentions Identity', 'Sexual Orientation')
) as m (old_name, subcategory, name)
join event_types old on old.name = m.old_name;

update event_types set active = false
where id in (select split_from from event_types where split_from is not null);

insert into event_types (category, subcategory, name, point_value) values
  ('Camera & Editing', 'Camera', 'Zoom on Something Missed', 10),
  ('Camera & Editing', 'Camera', '"Jim''s" the Camera', 10);

-- A balance vote on an event that was split counts for both halves.
update rule_votes r
set event_votes = (
  select coalesce(jsonb_object_agg(coalesce(half.id::text, v.key), v.value), '{}'::jsonb)
  from jsonb_each(r.event_votes) v
  left join event_types half on half.split_from::text = v.key
);
