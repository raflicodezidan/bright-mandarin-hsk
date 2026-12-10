// Tipe ini mengikuti bentuk keluaran `supabase gen types typescript`.
// Regenerasi setelah migrasi berubah:
//   npx supabase gen types typescript --project-id <project-ref> --schema public \
//     > lib/supabase/database.types.ts

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          username: string;
          full_name: string;
          role: Database["public"]["Enums"]["user_role"];
          is_active: boolean;
          avatar_path: string | null;
          email: string | null;
          created_at: string;
        };
        Insert: {
          id: string;
          username: string;
          full_name: string;
          role?: Database["public"]["Enums"]["user_role"];
          is_active?: boolean;
          avatar_path?: string | null;
          email?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          username?: string;
          full_name?: string;
          role?: Database["public"]["Enums"]["user_role"];
          is_active?: boolean;
          avatar_path?: string | null;
          email?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      teacher_students: {
        Row: {
          id: string;
          teacher_id: string;
          student_id: string;
          assigned_by: string | null;
          assigned_at: string;
          ended_at: string | null;
          ended_by: string | null;
        };
        Insert: {
          id?: string;
          teacher_id: string;
          student_id: string;
          assigned_by?: string | null;
          assigned_at?: string;
          ended_at?: string | null;
          ended_by?: string | null;
        };
        Update: {
          id?: string;
          teacher_id?: string;
          student_id?: string;
          assigned_by?: string | null;
          assigned_at?: string;
          ended_at?: string | null;
          ended_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "teacher_students_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "teacher_students_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      test_assignments: {
        Row: {
          id: string;
          test_id: string;
          teacher_id: string;
          assigned_by: string | null;
          assigned_at: string;
        };
        Insert: {
          id?: string;
          test_id: string;
          teacher_id: string;
          assigned_by?: string | null;
          assigned_at?: string;
        };
        Update: {
          id?: string;
          test_id?: string;
          teacher_id?: string;
          assigned_by?: string | null;
          assigned_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "test_assignments_test_id_fkey";
            columns: ["test_id"];
            isOneToOne: false;
            referencedRelation: "tests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "test_assignments_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      tests: {
        Row: {
          id: string;
          title: string;
          level: number;
          description: string;
          duration_minutes: number;
          status: Database["public"]["Enums"]["test_status"];
          created_by: string | null;
          pdf_path: string | null;
          student_pdf_path: string | null;
          listening_audio_path: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          level: number;
          description?: string;
          duration_minutes: number;
          status?: Database["public"]["Enums"]["test_status"];
          created_by?: string | null;
          pdf_path?: string | null;
          student_pdf_path?: string | null;
          listening_audio_path?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          level?: number;
          description?: string;
          duration_minutes?: number;
          status?: Database["public"]["Enums"]["test_status"];
          created_by?: string | null;
          pdf_path?: string | null;
          student_pdf_path?: string | null;
          listening_audio_path?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tests_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      questions: {
        Row: {
          id: string;
          test_id: string;
          section: Database["public"]["Enums"]["question_section"];
          position: number;
          prompt: string;
          image_path: string | null;
          audio_path: string | null;
          question_type: Database["public"]["Enums"]["question_type"];
          interaction_config: Json;
          created_at: string;
          weight: number;
        };
        Insert: {
          id?: string;
          test_id: string;
          section: Database["public"]["Enums"]["question_section"];
          position: number;
          prompt: string;
          image_path?: string | null;
          audio_path?: string | null;
          question_type?: Database["public"]["Enums"]["question_type"];
          interaction_config?: Json;
          created_at?: string;
          weight?: number;
        };
        Update: {
          id?: string;
          test_id?: string;
          section?: Database["public"]["Enums"]["question_section"];
          position?: number;
          prompt?: string;
          image_path?: string | null;
          audio_path?: string | null;
          question_type?: Database["public"]["Enums"]["question_type"];
          interaction_config?: Json;
          created_at?: string;
          weight?: number;
        };
        Relationships: [
          {
            foreignKeyName: "questions_test_id_fkey";
            columns: ["test_id"];
            isOneToOne: false;
            referencedRelation: "tests";
            referencedColumns: ["id"];
          },
        ];
      };
      question_options: {
        Row: {
          id: string;
          question_id: string;
          label: string;
          text: string;
          image_path: string | null;
        };
        Insert: {
          id?: string;
          question_id: string;
          label: string;
          text: string;
          image_path?: string | null;
        };
        Update: {
          id?: string;
          question_id?: string;
          label?: string;
          text?: string;
          image_path?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "question_options_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: false;
            referencedRelation: "questions";
            referencedColumns: ["id"];
          },
        ];
      };
      answer_keys: {
        Row: {
          question_id: string;
          correct_option_id: string;
        };
        Insert: {
          question_id: string;
          correct_option_id: string;
        };
        Update: {
          question_id?: string;
          correct_option_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "answer_keys_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: true;
            referencedRelation: "questions";
            referencedColumns: ["id"];
          },
        ];
      };
      interactive_answer_keys: {
        Row: { question_id: string; answer: Json; created_at: string; updated_at: string };
        Insert: { question_id: string; answer: Json; created_at?: string; updated_at?: string };
        Update: { question_id?: string; answer?: Json; created_at?: string; updated_at?: string };
        Relationships: [
          {
            foreignKeyName: "interactive_answer_keys_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: true;
            referencedRelation: "questions";
            referencedColumns: ["id"];
          },
        ];
      };
      attempts: {
        Row: {
          id: string;
          test_id: string;
          student_id: string;
          started_at: string;
          expires_at: string;
          submitted_at: string | null;
          status: Database["public"]["Enums"]["attempt_status"];
          correct_count: number | null;
          total_count: number | null;
          listening_correct: number | null;
          listening_total: number | null;
          reading_correct: number | null;
          reading_total: number | null;
          teacher_notes: string | null;
          teacher_notes_updated_at: string | null;
        };
        Insert: {
          id?: string;
          test_id: string;
          student_id: string;
          started_at?: string;
          expires_at: string;
          submitted_at?: string | null;
          status?: Database["public"]["Enums"]["attempt_status"];
          correct_count?: number | null;
          total_count?: number | null;
          listening_correct?: number | null;
          listening_total?: number | null;
          reading_correct?: number | null;
          reading_total?: number | null;
          teacher_notes?: string | null;
          teacher_notes_updated_at?: string | null;
        };
        Update: {
          id?: string;
          test_id?: string;
          student_id?: string;
          started_at?: string;
          expires_at?: string;
          submitted_at?: string | null;
          status?: Database["public"]["Enums"]["attempt_status"];
          correct_count?: number | null;
          total_count?: number | null;
          listening_correct?: number | null;
          listening_total?: number | null;
          reading_correct?: number | null;
          reading_total?: number | null;
          teacher_notes?: string | null;
          teacher_notes_updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "attempts_test_id_fkey";
            columns: ["test_id"];
            isOneToOne: false;
            referencedRelation: "tests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attempts_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      attempt_answers: {
        Row: {
          attempt_id: string;
          question_id: string;
          selected_option_id: string | null;
          answer_payload: Json;
          manual_points: number | null;
          answered_at: string;
        };
        Insert: {
          attempt_id: string;
          question_id: string;
          selected_option_id?: string | null;
          answer_payload?: Json;
          manual_points?: number | null;
          answered_at?: string;
        };
        Update: {
          attempt_id?: string;
          question_id?: string;
          selected_option_id?: string | null;
          answer_payload?: Json;
          manual_points?: number | null;
          answered_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attempt_answers_attempt_id_fkey";
            columns: ["attempt_id"];
            isOneToOne: false;
            referencedRelation: "attempts";
            referencedColumns: ["id"];
          },
        ];
      };
      materials: {
        Row: {
          id: string;
          title: string;
          description: string;
          level: number | null;
          storage_path: string;
          file_name: string;
          file_size: number;
          uploaded_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          description?: string;
          level?: number | null;
          storage_path: string;
          file_name: string;
          file_size?: number;
          uploaded_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          description?: string;
          level?: number | null;
          storage_path?: string;
          file_name?: string;
          file_size?: number;
          uploaded_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "materials_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      result_email_outbox: {
        Row: {
          id: string;
          attempt_id: string;
          recipient_role: string;
          recipient_email: string;
          recipient_name: string;
          round: number;
          status: string;
          attempts: number;
          last_error: string | null;
          sent_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          attempt_id: string;
          recipient_role: string;
          recipient_email: string;
          recipient_name?: string;
          round?: number;
          status?: string;
          attempts?: number;
          last_error?: string | null;
          sent_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          attempt_id?: string;
          recipient_role?: string;
          recipient_email?: string;
          recipient_name?: string;
          round?: number;
          status?: string;
          attempts?: number;
          last_error?: string | null;
          sent_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "result_email_outbox_attempt_id_fkey";
            columns: ["attempt_id"];
            isOneToOne: false;
            referencedRelation: "attempts";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      student_attempt_status: {
        Row: {
          id: string;
          test_id: string;
          started_at: string;
          expires_at: string;
          submitted_at: string | null;
          status: Database["public"]["Enums"]["attempt_status"];
        };
        Relationships: [];
      };
    };
    Functions: {
      is_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_owner: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_manager: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_teacher: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_staff: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_teacher_of_student: {
        Args: { p_student_id: string };
        Returns: boolean;
      };
      teacher_owns_test: {
        Args: { p_test_id: string };
        Returns: boolean;
      };
      teacher_can_access_test: {
        Args: { p_test_id: string };
        Returns: boolean;
      };
      teacher_can_review_test: {
        Args: { p_test_id: string };
        Returns: boolean;
      };
      teacher_can_access_question: {
        Args: { p_question_id: string };
        Returns: boolean;
      };
      teacher_owns_question: {
        Args: { p_question_id: string };
        Returns: boolean;
      };
      teacher_can_access_attempt: {
        Args: { p_attempt_id: string };
        Returns: boolean;
      };
      student_can_access_test: {
        Args: { p_test_id: string };
        Returns: boolean;
      };
      can_manage_attempt: {
        Args: { p_attempt_id: string };
        Returns: boolean;
      };
      has_attempt_for_test: {
        Args: { p_test_id: string };
        Returns: boolean;
      };
      assign_student_to_teacher: {
        Args: { p_teacher_id: string; p_student_id: string };
        Returns: undefined;
      };
      unassign_student: {
        Args: { p_student_id: string };
        Returns: undefined;
      };
      update_profile_avatar: {
        Args: { p_avatar_path: string };
        Returns: undefined;
      };
      set_test_assignments: {
        Args: { p_test_id: string; p_teacher_ids: string[] };
        Returns: undefined;
      };
      set_manual_answer_score: {
        Args: { p_attempt_id: string; p_question_id: string; p_points: number };
        Returns: undefined;
      };
      owner_teacher_kpis: {
        Args: Record<string, never>;
        Returns: {
          teacher_id: string;
          full_name: string;
          username: string;
          is_active: boolean;
          student_count: number;
          attempt_count: number;
          completed_count: number;
          avg_percentage: number;
          weak_student_count: number;
          last_activity_at: string | null;
        }[];
      };
      has_active_attempt: {
        Args: { p_test_id: string };
        Returns: boolean;
      };
      has_active_attempt_for_question: {
        Args: { p_question_id: string };
        Returns: boolean;
      };
      get_test_summary: {
        Args: { p_test_id: string };
        Returns: {
          id: string;
          title: string;
          level: number;
          description: string;
          duration_minutes: number;
          listening_count: number;
          reading_count: number;
          total_count: number;
        }[];
      };
      get_test_summaries: {
        Args: { p_test_ids: string[] };
        Returns: {
          id: string;
          title: string;
          level: number;
          description: string;
          duration_minutes: number;
          listening_count: number;
          reading_count: number;
          total_count: number;
        }[];
      };
      get_test_list_stats: {
        Args: { p_test_ids: string[] };
        Returns: {
          test_id: string;
          question_count: number;
          attempt_count: number;
        }[];
      };
      get_student_tests: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          title: string;
          level: number;
          description: string;
          duration_minutes: number;
          test_status: Database["public"]["Enums"]["test_status"];
          listening_count: number;
          reading_count: number;
          total_count: number;
          attempt_id: string | null;
          attempt_status: Database["public"]["Enums"]["attempt_status"] | null;
          attempt_expires_at: string | null;
          updated_at: string;
        }[];
      };
      get_student_test_detail: {
        Args: { p_test_id: string };
        Returns: {
          id: string;
          title: string;
          level: number;
          description: string;
          duration_minutes: number;
          listening_count: number;
          reading_count: number;
          total_count: number;
          attempt_id: string | null;
          attempt_status: Database["public"]["Enums"]["attempt_status"] | null;
          attempt_expires_at: string | null;
        }[];
      };
      get_attempt_paper: {
        Args: { p_test_id: string };
        Returns: {
          attempt_id: string;
          attempt_status: Database["public"]["Enums"]["attempt_status"];
          attempt_expires_at: string;
          server_now: string;
          test_title: string;
          student_pdf_path: string | null;
          question_id: string | null;
          section: Database["public"]["Enums"]["question_section"] | null;
          question_position: number | null;
          prompt: string | null;
          image_path: string | null;
          audio_path: string | null;
          question_type: Database["public"]["Enums"]["question_type"] | null;
          interaction_config: Json | null;
          options: Json;
          selected_option_id: string | null;
          answer_payload: Json | null;
        }[];
      };
      start_attempt: {
        Args: { p_test_id: string };
        Returns: {
          attempt_id: string;
          attempt_expires_at: string;
          server_now: string;
        }[];
      };
      save_answer: {
        Args: {
          p_attempt_id: string;
          p_question_id: string;
          p_option_id: string;
        };
        Returns: undefined;
      };
      save_interactive_answer: {
        Args: { p_attempt_id: string; p_question_id: string; p_answer: Json };
        Returns: undefined;
      };
      submit_attempt: {
        Args: { p_attempt_id: string };
        Returns: {
          id: string;
          status: Database["public"]["Enums"]["attempt_status"];
        }[];
      };
      finalize_expired_attempts: {
        Args: Record<string, never>;
        Returns: number;
      };
      reset_attempt: {
        Args: { p_attempt_id: string };
        Returns: undefined;
      };
      update_attempt_teacher_notes: {
        Args: { p_attempt_id: string; p_notes: string };
        Returns: undefined;
      };
      save_question: {
        Args: {
          p_test_id: string;
          p_question_id: string | null;
          p_section: Database["public"]["Enums"]["question_section"];
          p_prompt: string;
          p_image_path: string | null;
          p_audio_path: string | null;
          p_options: Json;
          p_correct_label: string;
          p_weight?: number;
        };
        Returns: string;
      };
      save_interactive_question: {
        Args: {
          p_test_id: string;
          p_question_id: string | null;
          p_section: Database["public"]["Enums"]["question_section"];
          p_type: Database["public"]["Enums"]["question_type"];
          p_prompt: string;
          p_config: Json;
          p_answer_key: Json;
          p_weight?: number;
        };
        Returns: string;
      };
      interactive_question_payload: {
        Args: { p_question_id: string };
        Returns: Json;
      };
      delete_question: {
        Args: { p_question_id: string };
        Returns: string;
      };
      move_question: {
        Args: { p_question_id: string; p_direction: number };
        Returns: undefined;
      };
      duplicate_test: {
        Args: { p_test_id: string; p_media_map?: Json };
        Returns: string;
      };
      update_question_text: {
        Args: {
          p_test_id: string;
          p_question_id: string;
          p_prompt: string;
          p_options: Json;
          p_correct_label: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      user_role: "owner" | "admin" | "teacher" | "student";
      question_type: "multiple_choice" | "matching" | "hanzi_blank" | "rearrange_sentence" | "writing";
      test_status: "draft" | "open" | "closed" | "archived";
      question_section: "listening" | "reading";
      attempt_status: "in_progress" | "submitted" | "expired";
    };
    CompositeTypes: Record<string, never>;
  };
};

type PublicSchema = Database["public"];

export type Tables<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Update"];
export type Views<T extends keyof PublicSchema["Views"]> =
  PublicSchema["Views"][T]["Row"];
export type Functions<T extends keyof PublicSchema["Functions"]> =
  PublicSchema["Functions"][T];
export type Enums<T extends keyof PublicSchema["Enums"]> =
  PublicSchema["Enums"][T];
