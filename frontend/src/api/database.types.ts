
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"detail": NonNullable<Json>,"id": number,"occurred_at": string,"target_id": string | null,"target_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"detail"?: NonNullable<Json>,"id"?: never,"occurred_at"?: string,"target_id"?: string | null,"target_type": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"detail"?: NonNullable<Json>,"id"?: never,"occurred_at"?: string,"target_id"?: string | null,"target_type"?: string
                  }
                  Relationships: [
                    
                  ]
                },"categories": {
                  Row: {
                    "color": string,"id": string,"is_active": boolean,"name": string,"project_id": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "color": string,"id"?: string,"is_active"?: boolean,"name": string,"project_id": string,"sort_order"?: number
                  }
                  Update: {
                    "color"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"project_id"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "categories_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"event_revisions": {
                  Row: {
                    "change_type": string,"changed_at": string,"changed_by": string | null,"event_id": string,"id": string,"revision": number,"snapshot": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "change_type": string,"changed_at"?: string,"changed_by"?: string | null,"event_id": string,"id"?: string,"revision": number,"snapshot": NonNullable<Json>
                  }
                  Update: {
                    "change_type"?: string,"changed_at"?: string,"changed_by"?: string | null,"event_id"?: string,"id"?: string,"revision"?: number,"snapshot"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_revisions_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_revisions_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"event_tags": {
                  Row: {
                    "event_id": string,"project_id": string,"tag_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"project_id": string,"tag_id": string
                  }
                  Update: {
                    "event_id"?: string,"project_id"?: string,"tag_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_tags_event_fk"
      columns: ["event_id","project_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id","project_id"]
    },{
      foreignKeyName: "event_tags_tag_fk"
      columns: ["tag_id","project_id"]
isOneToOne: false
      referencedRelation: "tags"
      referencedColumns: ["id","project_id"]
    }
                  ]
                },"events": {
                  Row: {
                    "assigned_date": string | null,"assignee_id": string | null,"category_custom": string | null,"category_id": string | null,"created_at": string,"deleted_at": string | null,"due_date": string | null,"event_date": string,"full_control": boolean,"id": string,"links": NonNullable<Json>,"motivation": string,"project_id": string,"result": string,"revision": number,"status_agile": string,"status_basic": string,"title": string,"updated_at": string,"user_id": string,"what": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_date"?: string | null,"assignee_id"?: string | null,"category_custom"?: string | null,"category_id"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"due_date"?: string | null,"event_date": string,"full_control"?: boolean,"id"?: string,"links"?: NonNullable<Json>,"motivation"?: string,"project_id": string,"result"?: string,"revision"?: number,"status_agile"?: string,"status_basic"?: string,"title"?: string,"updated_at"?: string,"user_id": string,"what": string
                  }
                  Update: {
                    "assigned_date"?: string | null,"assignee_id"?: string | null,"category_custom"?: string | null,"category_id"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"due_date"?: string | null,"event_date"?: string,"full_control"?: boolean,"id"?: string,"links"?: NonNullable<Json>,"motivation"?: string,"project_id"?: string,"result"?: string,"revision"?: number,"status_agile"?: string,"status_basic"?: string,"title"?: string,"updated_at"?: string,"user_id"?: string,"what"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "approved_at": string | null,"approved_by": string | null,"created_at": string,"display_name": string,"email": string,"id": string,"removed_at": string | null,"role": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"display_name": string,"email": string,"id": string,"removed_at"?: string | null,"role"?: string,"status"?: string
                  }
                  Update: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"display_name"?: string,"email"?: string,"id"?: string,"removed_at"?: string | null,"role"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"project_members": {
                  Row: {
                    "created_at": string,"is_lead": boolean,"project_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"is_lead"?: boolean,"project_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"is_lead"?: boolean,"project_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_members_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"name": string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"tags": {
                  Row: {
                    "created_at": string,"created_by": string,"id": string,"name": string,"project_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"name": string,"project_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"name"?: string,"project_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tags_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tags_user_id_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "admin_add_project_member":
{ Args: { "p_project_id": string,"p_user_id": string }; Returns: undefined
                           },
"admin_assert_can_create_account":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"admin_assert_can_remove_account":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"admin_assert_can_reset_password":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"admin_create_project":
{ Args: { "p_name": string }; Returns: string
                           },
"admin_delete_project":
{ Args: { "p_project_id": string }; Returns: undefined
                           },
"admin_finalize_created_account":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"admin_finish_remove_account":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"admin_record_password_reset":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"admin_remove_project_member":
{ Args: { "p_project_id": string,"p_user_id": string }; Returns: undefined
                           },
"admin_set_account_status":
{ Args: { "p_status": string,"p_user_id": string }; Returns: undefined
                           },
"admin_set_project_archived":
{ Args: { "p_archived": boolean,"p_project_id": string }; Returns: undefined
                           },
"admin_set_project_lead":
{ Args: { "p_is_lead": boolean,"p_project_id": string,"p_user_id": string }; Returns: undefined
                           },
"admin_set_role":
{ Args: { "p_role": string,"p_user_id": string }; Returns: undefined
                           },
"assign_event":
{ Args: { "p_assignee_id": string,"p_category_custom": string,"p_category_id": string,"p_due_date": string,"p_event_date": string,"p_links": Json,"p_motivation": string,"p_project_id": string,"p_result": string,"p_status_agile": string,"p_status_basic": string,"p_tag_names": (string)[],"p_title"?: string,"p_today"?: string,"p_what": string }; Returns: Json
                           },
"create_event":
{ Args: { "p_category_custom": string,"p_category_id": string,"p_due_date": string,"p_event_date": string,"p_links": Json,"p_motivation": string,"p_project_id": string,"p_result": string,"p_status_agile": string,"p_status_basic": string,"p_tag_names": (string)[],"p_title"?: string,"p_today"?: string,"p_what": string }; Returns: Json
                           },
"create_tag":
{ Args: { "p_name": string,"p_project_id": string }; Returns: Json
                           },
"delete_event":
{ Args: { "p_event_id": string,"p_expected_revision": number }; Returns: Json
                           },
"delete_tag":
{ Args: { "p_tag_id": string }; Returns: Json
                           },
"hook_before_user_created":
{ Args: { "event": Json }; Returns: Json
                           },
"import_events":
{ Args: { "p_project_id": string,"p_rows": Json,"p_today"?: string }; Returns: Json
                           },
"list_project_members":
{ Args: { "p_project_id": string }; Returns: {
              "display_name": string,"id": string,"is_lead": boolean,"is_removed": boolean
            }[]
                           },
"reassign_event":
{ Args: { "p_assignee_id": string,"p_event_id": string,"p_expected_revision": number,"p_today"?: string }; Returns: Json
                           },
"rename_tag":
{ Args: { "p_name": string,"p_tag_id": string }; Returns: Json
                           },
"restore_event":
{ Args: { "p_event_id": string,"p_expected_revision": number }; Returns: Json
                           },
"set_basic_status":
{ Args: { "p_event_id": string,"p_expected_revision": number,"p_status": string }; Returns: Json
                           },
"set_event_full_control":
{ Args: { "p_event_id": string,"p_expected_revision": number,"p_on": boolean }; Returns: Json
                           },
"update_event":
{ Args: { "p_category_custom": string,"p_category_id": string,"p_due_date": string,"p_event_date": string,"p_event_id": string,"p_expected_revision": number,"p_links": Json,"p_motivation": string,"p_result": string,"p_status_agile": string,"p_status_basic": string,"p_tag_names": (string)[],"p_title"?: string,"p_today"?: string,"p_what": string }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
