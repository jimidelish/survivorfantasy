-- One-off: puts Season 51's events into the categories in
-- lib/eventCategories.ts. Doesn't touch ids, point values, logged events or
-- votes. Needs weekly_winner_points from schema.sql, which finds the winner
-- event by name alone. Safe to run twice.
update event_types set name = 'Swears' where name = '!!Swears!!';

update event_types set category = case
  when name in ('Cries', 'Rolls Eyes', 'Swears', 'Has a (Liz style) Meltdown') then 'Reactions'
  when name like 'Mentions %' or name = 'Uses Gen Z or Gen Alpha Language' then 'Said on Camera'
  when name in ('Sing or Dance', 'Pukes/Diarrhea', 'Gets Drunk or Tipsy', 'Wardrobe Malfunction',
    'Trips or Falls') then 'Action'
  when name in ('Catches Animal or Sea Life', 'Climbs Tree', 'Leads Yoga or Activity', 'Makes Fire',
    'Reads Tree Mail') then 'Camp Life'
  when name = 'Perfect Dive' then 'Challenges'
  when name in ('Loses their vote', 'Journey or Exile', 'Treated for Medical', 'Flips Mr. Beast Coin')
    then 'Game Event'
  when name like 'Eliminated - %' or name like 'Finale - %'
    or name in ('Applause while Voted Out', 'Gives Away Immunity Necklace') then 'Tribal & Endgame'
  when name like 'Edit - %' then 'The Edit'
  else category
end;
