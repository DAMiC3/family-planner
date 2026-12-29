// Types for the `family_planner` schema.
// Mirrors supabase/migrations/20261116120000_family_planner_init.sql.
// Update this file whenever you add a migration.

export type MemberRole = "parent" | "child" | "other";
export type EventPermission = "allowed" | "approval" | "blocked";
export type EventStatus = "approved" | "pending" | "declined";
export type RuleArea = "everything" | "events" | "tasks" | "shopping" | "meals" | "requests";
export type MealType = "breakfast" | "lunch" | "dinner" | "snack";

type Table<Row, Insert, Update = Partial<Insert>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Family = {
  id: string;
  name: string;
  invite_code: string;
  timezone: string;
  car_auto_assign_hours: number;
  sleep_ask_period: "weekend" | "next7" | "nextweek" | null;
  sleep_ask_last_sent: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type FamilyMember = {
  family_id: string;
  user_id: string;
  display_name: string;
  role: MemberRole;
  color: string;
  event_permission: EventPermission;
  can_assign_cars: boolean;
  nickname: string | null;
  can_edit_profile: boolean;
  family_confirmed: boolean | null;
  avatar_path: string | null;
  avatar_updated_at: string | null;
  joined_at: string;
  /** Filled in by the app (a signed link to the private picture); not a database column. */
  avatar_url?: string | null;
};

export type FavoriteCategory = "event" | "shopping" | "meal" | "task" | "activity" | "sleep" | "guest";

export type Favorite = {
  id: string;
  user_id: string;
  category: FavoriteCategory;
  value: string;
  created_at: string;
};

export type SleepEntry = {
  family_id: string;
  user_id: string;
  date: string;
  place_name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  /** People from outside the family sleeping over with this person. */
  guests: string[];
  updated_by: string | null;
  updated_at: string;
};

export type SleepRequest = {
  id: string;
  family_id: string;
  start_date: string;
  end_date: string;
  /** null = everyone in the family. */
  user_ids: string[] | null;
  created_by: string | null;
  created_at: string;
  notified_at: string | null;
};

export type LocationWindow = {
  id: string;
  family_id: string;
  /** 0 = Sunday … 6 = Saturday; null = every day. */
  days: number[] | null;
  /** A once-off date (then days is null). */
  date: string | null;
  /** Who it applies to; null = everyone. */
  user_ids: string[] | null;
  start_time: string;
  end_time: string;
  created_by: string | null;
  created_at: string;
};

export type MemberLocation = {
  family_id: string;
  user_id: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  updated_at: string;
};

export type CalendarEvent = {
  id: string;
  family_id: string;
  title: string;
  description: string | null;
  location: string | null;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  assigned_to: string | null;
  kind: "event" | "slot";
  requests_close_at: string | null;
  chosen_request_id: string | null;
  lat: number | null;
  lng: number | null;
  /** Where it ends / pick-up (can differ from the drop-off). */
  end_location: string | null;
  end_lat: number | null;
  end_lng: number | null;
  driver_id: string | null;
  status: EventStatus;
  visibility: "public" | "private";
  /** false = the creator made it for other people and isn't going themselves. */
  owner_going: boolean;
  invitees_can_edit: boolean;
  car_id: string | null;
  arrive_by: string | null;
  pickup_at: string | null;
  leave_by: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type Task = {
  id: string;
  family_id: string;
  title: string;
  notes: string | null;
  due_date: string | null;
  /** Due at an exact time (set for tasks that come from an activity, or when a time is picked). */
  due_at: string | null;
  points: number;
  /** Old single-person field; use `assignees`. */
  assigned_to: string | null;
  /** Everyone doing this task (empty = anyone can pick it up). Done when any of them ticks it off. */
  assignees: string[];
  completed_at: string | null;
  completed_by: string | null;
  event_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type DueWhen = "day_before" | "before_start" | "by_end";

/** A task that's sent automatically when an activity is put on the calendar. */
export type ActivityTaskTemplate = {
  id: string;
  family_id: string;
  activity: string;
  title: string;
  /** Old fields; use assignees / anchor / offset_minutes. */
  assigned_to: string | null;
  due_when: DueWhen;
  /** Who does it (empty = assign later: anyone can pick it up). */
  assignees: string[];
  /** Complete by: offset_minutes before (negative) or after (positive) the event's start or end. */
  anchor: "start" | "end";
  offset_minutes: number;
  position: number;
  created_by: string | null;
  created_at: string;
};

export type ShoppingList = {
  id: string;
  family_id: string;
  name: string;
  created_by: string;
  created_at: string;
};

export type ShoppingItem = {
  id: string;
  list_id: string;
  family_id: string;
  name: string;
  quantity: string | null;
  checked: boolean;
  checkers_url: string | null;
  added_by: string;
  created_at: string;
};

export type Meal = {
  id: string;
  family_id: string;
  date: string;
  meal_type: MealType;
  title: string;
  notes: string | null;
  created_by: string;
  created_at: string;
};

export type ActivityRequest = {
  id: string;
  family_id: string;
  event_id: string;
  title: string;
  notes: string | null;
  requested_by: string;
  created_at: string;
};

export type ActivityVote = { request_id: string; user_id: string; family_id: string; created_at: string };

export type MemberRule = {
  id: string;
  family_id: string;
  target_user: string | null;
  target_role: MemberRole | null;
  area: RuleArea;
  days: number[] | null;
  start_time: string | null;
  end_time: string | null;
  start_date: string | null;
  end_date: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
};

export type Invite = {
  id: string;
  family_id: string;
  email: string;
  role: MemberRole;
  invited_by: string | null;
  created_at: string;
  accepted_at: string | null;
};

export type MyInvite = {
  id: string;
  family_id: string;
  family_name: string;
  role: MemberRole;
  invited_by_name: string | null;
  created_at: string;
};

export type Notification = {
  id: string;
  user_id: string;
  family_id: string | null;
  kind: string;
  title: string;
  body: string | null;
  url: string | null;
  created_at: string;
  read_at: string | null;
};

export type PushSubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
};

export type Car = {
  id: string;
  family_id: string;
  name: string;
  color: string;
  is_default: boolean;
  created_by: string | null;
  created_at: string;
};

export type EventInvite = {
  event_id: string;
  user_id: string;
  family_id: string;
  status: "pending" | "accepted" | "declined";
  invited_by: string | null;
  created_at: string;
  responded_at: string | null;
};

export type SavedPlace = {
  id: string;
  user_id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  is_home: boolean;
  created_at: string;
};

export type ChangeLogRow = {
  id: number;
  family_id: string;
  table_name: string;
  row_id: string;
  action: "insert" | "update" | "delete";
  changed_by: string | null;
  changed_at: string;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
};

export type Database = {
  family_planner: {
    Tables: {
      families: Table<Family, never, Partial<Pick<Family, "name" | "timezone" | "car_auto_assign_hours" | "sleep_ask_period">>>;
      family_members: Table<
        FamilyMember,
        never,
        Partial<
          Pick<
            FamilyMember,
            | "display_name"
            | "color"
            | "role"
            | "event_permission"
            | "can_assign_cars"
            | "nickname"
            | "can_edit_profile"
            | "family_confirmed"
            | "avatar_path"
            | "avatar_updated_at"
          >
        >
      >;
      events: Table<
        CalendarEvent,
        Pick<CalendarEvent, "family_id" | "title" | "starts_at"> &
          Partial<
            Pick<
              CalendarEvent,
              | "description"
              | "location"
              | "ends_at"
              | "all_day"
              | "assigned_to"
              | "kind"
              | "requests_close_at"
              | "chosen_request_id"
              | "lat"
              | "lng"
              | "end_location"
              | "end_lat"
              | "end_lng"
              | "driver_id"
              | "status"
              | "visibility"
              | "owner_going"
              | "invitees_can_edit"
              | "car_id"
              | "arrive_by"
              | "pickup_at"
              | "leave_by"
            >
          >
      >;
      activity_task_templates: Table<
        ActivityTaskTemplate,
        Pick<ActivityTaskTemplate, "family_id" | "activity" | "title"> & Partial<Pick<ActivityTaskTemplate, "assignees" | "anchor" | "offset_minutes" | "position">>,
        Partial<Pick<ActivityTaskTemplate, "activity" | "title" | "assignees" | "anchor" | "offset_minutes" | "position">>
      >;
      tasks: Table<
        Task,
        Pick<Task, "family_id" | "title"> &
          Partial<
            Pick<Task, "notes" | "due_date" | "due_at" | "points" | "assigned_to" | "assignees" | "completed_at" | "completed_by" | "event_id">
          >
      >;
      shopping_lists: Table<ShoppingList, Pick<ShoppingList, "family_id"> & Partial<Pick<ShoppingList, "name">>>;
      shopping_items: Table<
        ShoppingItem,
        Pick<ShoppingItem, "list_id" | "family_id" | "name"> &
          Partial<Pick<ShoppingItem, "quantity" | "checked" | "checkers_url">>
      >;
      activity_requests: Table<
        ActivityRequest,
        Pick<ActivityRequest, "family_id" | "event_id" | "title"> & Partial<Pick<ActivityRequest, "notes">>,
        Partial<Pick<ActivityRequest, "title" | "notes">>
      >;
      activity_votes: Table<ActivityVote, Pick<ActivityVote, "request_id" | "family_id">, never>;
      member_rules: Table<
        MemberRule,
        Pick<MemberRule, "family_id"> &
          Partial<
            Pick<
              MemberRule,
              "target_user" | "target_role" | "area" | "days" | "start_time" | "end_time" | "start_date" | "end_date" | "note"
            >
          >
      >;
      invites: Table<Invite, Pick<Invite, "family_id" | "email" | "role">, never>;
      notifications: Table<Notification, never, Pick<Notification, "read_at">>;
      push_subscriptions: Table<PushSubscriptionRow, never, never>;
      saved_places: Table<
        SavedPlace,
        Pick<SavedPlace, "name" | "address" | "lat" | "lng"> & Partial<Pick<SavedPlace, "is_home">>
      >;
      change_log: Table<ChangeLogRow, never, never>;
      cars: Table<Car, Pick<Car, "family_id" | "name" | "color"> & Partial<Pick<Car, "is_default">>>;
      favorites: Table<Favorite, Pick<Favorite, "category" | "value">, never>;
      sleep_entries: Table<
        SleepEntry,
        Pick<SleepEntry, "family_id" | "user_id" | "date" | "place_name"> & Partial<Pick<SleepEntry, "address" | "lat" | "lng" | "guests">>,
        Partial<Pick<SleepEntry, "place_name" | "address" | "lat" | "lng" | "guests">>
      >;
      location_windows: Table<LocationWindow, Pick<LocationWindow, "family_id" | "start_time" | "end_time"> & Partial<Pick<LocationWindow, "days" | "date" | "user_ids">>>;
      sleep_requests: Table<SleepRequest, Pick<SleepRequest, "family_id" | "start_date" | "end_date"> & Partial<Pick<SleepRequest, "user_ids">>, never>;
      member_locations: Table<MemberLocation, Omit<MemberLocation, "accuracy" | "updated_at"> & Partial<Pick<MemberLocation, "accuracy" | "updated_at">>>;
      event_invites: Table<EventInvite, Pick<EventInvite, "event_id" | "user_id" | "family_id">, Pick<EventInvite, "status">>;
      meals: Table<
        Meal,
        Pick<Meal, "family_id" | "date" | "title"> & Partial<Pick<Meal, "meal_type" | "notes">>
      >;
    };
    Views: Record<string, never>;
    Functions: {
      create_family: { Args: { p_name: string; p_display_name: string }; Returns: Family };
      join_family: { Args: { p_invite_code: string; p_display_name: string }; Returns: Family };
      regenerate_invite_code: { Args: { p_family_id: string }; Returns: string };
      set_event_status: { Args: { p_event_id: string; p_status: "approved" | "declined" }; Returns: undefined };
      is_family_member: { Args: { p_family_id: string }; Returns: boolean };
      is_family_parent: { Args: { p_family_id: string }; Returns: boolean };
      can_write: { Args: { p_family_id: string; p_area: RuleArea }; Returns: boolean };
      can_edit_event: { Args: { p_event_id: string }; Returns: boolean };
      is_event_invitee: { Args: { p_event_id: string }; Returns: boolean };
      my_invites: { Args: Record<string, never>; Returns: MyInvite[] };
      accept_invite: { Args: { p_invite_id: string; p_display_name: string }; Returns: Family };
      save_push_subscription: {
        Args: { p_endpoint: string; p_p256dh: string; p_auth: string; p_user_agent: string };
        Returns: undefined;
      };
      vapid_public_key: { Args: Record<string, never>; Returns: string | null };
    };
    Enums: { member_role: MemberRole; meal_type: MealType; rule_area: RuleArea };
    CompositeTypes: Record<string, never>;
  };
};
