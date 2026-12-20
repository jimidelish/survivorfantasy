-- One-off: moves every event into the categories in lib/eventCategories.ts.
-- Only changes categories. Names, ids, point values, logged events and votes
-- are untouched. Needs the version of the app that finds trigger events by
-- name alone, and the weekly_winner_points view below does the same.
-- Safe to run twice.
begin;

create or replace view weekly_winner_points with (security_invoker = on) as
select wwp.user_id, won.episode_id, sum(2 * esl.survivors_left) as points, wwp.game_id
from (
  select distinct on (ep.season_id) ep.season_id, ev.episode_id, ev.survivor_id
  from events ev
  join event_types et on et.id = ev.event_type_id
  join episodes ep on ep.id = ev.episode_id
  where et.name = 'Finale - Wins the Game'
  order by ep.season_id, ev.created_at desc
) won
join episodes pe on pe.season_id = won.season_id
join weekly_winner_picks wwp on wwp.episode_id = pe.id and wwp.survivor_id = won.survivor_id
join episode_survivors_left esl on esl.episode_id = pe.id
group by wwp.user_id, won.episode_id, wwp.game_id;

update event_types set category = case
  when name in ('Cries', 'Rolls Eyes', '!!Swears!!', 'Has a (Liz style) Meltdown') then 'Reactions'
  when name in ('Perfect Dive') then 'Challenges'
  when name in ('Reads Tree Mail', 'Journey or Exile', 'Flips Mr. Beast Coin', 'Treated for Medical')
    then 'Camp Life'
  when name like 'Edit - %' then 'The Edit'
  when category = 'Vocal' then 'Said on Camera'
  when category = 'Physical Action' then 'Camp Life'
  when category = 'Game Event' then 'Tribal & Endgame'
  else category
end
where category in ('Vocal', 'Physical Action', 'Game Event');

commit;
