-- Visitor detail for the admin visits page: where the visit came from (ad, social, search, direct),
-- the campaign name from the link, the device type from screen width, and a first-party random
-- browser id so a returning visitor is recognised. No IP, no user agent, no personal data.
alter table public.traffic_events
  add column source text,
  add column campaign text,
  add column device text,
  add column visitor_id text,
  add column is_returning boolean;

alter table public.traffic_events
  add constraint traffic_events_source_check check (source is null or source = any (array['meta_ad', 'facebook', 'instagram', 'google', 'tiktok', 'whatsapp', 'other', 'direct'])),
  add constraint traffic_events_campaign_check check (campaign is null or char_length(campaign) <= 100),
  add constraint traffic_events_device_check check (device is null or device = any (array['mobile', 'tablet', 'desktop'])),
  add constraint traffic_events_visitor_id_check check (visitor_id is null or char_length(visitor_id) between 8 and 64);

grant insert (source, campaign, device, visitor_id, is_returning) on public.traffic_events to anon;
