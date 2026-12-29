export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      business_members: {
        Row: {
          business_id: string
          created_at: string
          id: string
          role: Database["public"]["Enums"]["business_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["business_role"]
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["business_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_members_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      businesses: {
        Row: {
          created_at: string
          created_by: string
          currency: string
          id: string
          name: string
          name_ar: string | null
          timezone: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          currency?: string
          id?: string
          name: string
          name_ar?: string | null
          timezone?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          currency?: string
          id?: string
          name?: string
          name_ar?: string | null
          timezone?: string
        }
        Relationships: []
      }
      cash_drawer_movements: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          created_by: string
          id: string
          reason: string
          shift_id: string
          type: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          created_by: string
          id?: string
          reason: string
          shift_id: string
          type: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          created_by?: string
          id?: string
          reason?: string
          shift_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_drawer_movements_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_drawer_movements_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          bar_done_at: string | null
          business_id: string
          change: number
          created_at: string
          created_by: string
          currency: string
          discount: number
          id: string
          kitchen_done_at: string | null
          station_done: Json
          lines: NonNullable<Json>
          method: string | null
          order_number: number
          order_type: string | null
          pager_number: string | null
          paid_at: string | null
          payment_status: string
          payments: Json | null
          shift_id: string | null
          status: string
          subtotal: number
          tax: number
          tax_included: boolean
          tax_rate: number | null
          tendered: number
          total: number
        }
        ComputedFields: never
        Insert: {
          bar_done_at?: string | null
          business_id: string
          change?: number
          created_at?: string
          created_by: string
          currency: string
          discount?: number
          id?: string
          kitchen_done_at?: string | null
          station_done?: Json
          lines: NonNullable<Json>
          method?: string | null
          order_number: number
          order_type?: string | null
          pager_number?: string | null
          paid_at?: string | null
          payment_status?: string
          payments?: Json | null
          shift_id?: string | null
          status?: string
          subtotal: number
          tax?: number
          tax_included?: boolean
          tax_rate?: number | null
          tendered?: number
          total: number
        }
        Update: {
          bar_done_at?: string | null
          business_id?: string
          change?: number
          created_at?: string
          created_by?: string
          currency?: string
          discount?: number
          id?: string
          kitchen_done_at?: string | null
          station_done?: Json
          lines?: NonNullable<Json>
          method?: string | null
          order_number?: number
          order_type?: string | null
          pager_number?: string | null
          paid_at?: string | null
          payment_status?: string
          payments?: Json | null
          shift_id?: string | null
          status?: string
          subtotal?: number
          tax?: number
          tax_included?: boolean
          tax_rate?: number | null
          tendered?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_settings: {
        Row: {
          business_id: string
          currency: string
          item_discounts: boolean
          payment_options: string[]
          special_requests: NonNullable<Json>
          stations: Json | null
          store_details: NonNullable<Json>
          updated_at: string
          vat_included: boolean
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          currency?: string
          item_discounts?: boolean
          payment_options?: string[]
          special_requests?: NonNullable<Json>
          stations?: Json | null
          store_details?: NonNullable<Json>
          updated_at?: string
          vat_included?: boolean
          vat_rate?: number
        }
        Update: {
          business_id?: string
          currency?: string
          item_discounts?: boolean
          payment_options?: string[]
          special_requests?: NonNullable<Json>
          stations?: Json | null
          store_details?: NonNullable<Json>
          updated_at?: string
          vat_included?: boolean
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "pos_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_sync_operations: {
        Row: {
          business_id: string
          created_at: string
          operation_id: string
          revision: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          operation_id: string
          revision: number
        }
        Update: {
          business_id?: string
          created_at?: string
          operation_id?: string
          revision?: number
        }
        Relationships: [
          {
            foreignKeyName: "pos_sync_operations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_sync_state: {
        Row: {
          business_id: string
          revision: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          revision?: number
        }
        Update: {
          business_id?: string
          revision?: number
        }
        Relationships: [
          {
            foreignKeyName: "pos_sync_state_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          active: boolean
          barcode: string | null
          business_id: string
          category: string
          created_at: string
          emoji: string | null
          id: string
          name: string
          name_ar: string | null
          price: number
          stock: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          barcode?: string | null
          business_id: string
          category: string
          created_at?: string
          emoji?: string | null
          id?: string
          name: string
          name_ar?: string | null
          price?: number
          stock?: number
        }
        Update: {
          active?: boolean
          barcode?: string | null
          business_id?: string
          category?: string
          created_at?: string
          emoji?: string | null
          id?: string
          name?: string
          name_ar?: string | null
          price?: number
          stock?: number
        }
        Relationships: [
          {
            foreignKeyName: "products_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          business_id: string
          cashier_name: string
          cashier_user_id: string
          closed_at: string | null
          counted_cash: number | null
          currency: string
          discrepancy: number | null
          id: string
          opened_at: string
          opening_float: number
          summary: Json | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          cashier_name: string
          cashier_user_id: string
          closed_at?: string | null
          counted_cash?: number | null
          currency: string
          discrepancy?: number | null
          id?: string
          opened_at?: string
          opening_float: number
          summary?: Json | null
        }
        Update: {
          business_id?: string
          cashier_name?: string
          cashier_user_id?: string
          closed_at?: string | null
          counted_cash?: number | null
          currency?: string
          discrepancy?: number | null
          id?: string
          opened_at?: string
          opening_float?: number
          summary?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "shifts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      commit_pos_changes: {
        Args: {
          _business_id: string
          _expected_revision: number
          _import?: boolean
          _operation_id: string
          _patch: Json
        }
        Returns: number
      }
      create_business: { Args: { _name: string }; Returns: string }
      user_business_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      user_business_ids_with: {
        Args: { _roles: Database["public"]["Enums"]["business_role"][] }
        Returns: string[]
      }
    }
    Enums: {
      business_role: "owner" | "admin" | "cashier" | "barista"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      business_role: ["owner", "admin", "cashier", "barista"],
    },
  },
} as const
