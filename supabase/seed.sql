-- Invented demo places. Replace with verified pharmacies and washrooms before real use.
insert into public.facilities (name, type, area, details)
select * from (values
  ('Sample Pharmacy A',       'Pharmacy', 'Central', 'Sells pads and tampons. Hours: 8am to 11pm'),
  ('Sample Pharmacy B',       'Pharmacy', 'North',   'Sells pads. Hours: 24 hours'),
  ('Sample Mall Washroom',    'Washroom', 'Central', 'Women''s washroom, pad vending machine'),
  ('Sample Station Washroom', 'Washroom', 'South',   'Paid washroom, disposal bin'),
  ('Sample Cafe Washroom',    'Washroom', 'North',   'Customers only')
) as v(name, type, area, details)
where not exists (select 1 from public.facilities);
