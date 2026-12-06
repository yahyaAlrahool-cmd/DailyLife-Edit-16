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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      correction_cards: {
        Row: {
          correction_category: string | null
          created_at: string
          explanation: string | null
          id: string
          improved_text: string
          original_text: string
          saved_as_phrase: boolean
          source_id: string
          source_type: string
          user_id: string
        }
        Insert: {
          correction_category?: string | null
          created_at?: string
          explanation?: string | null
          id?: string
          improved_text: string
          original_text: string
          saved_as_phrase?: boolean
          source_id: string
          source_type: string
          user_id: string
        }
        Update: {
          correction_category?: string | null
          created_at?: string
          explanation?: string | null
          id?: string
          improved_text?: string
          original_text?: string
          saved_as_phrase?: boolean
          source_id?: string
          source_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "correction_cards_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_statistics: {
        Row: {
          activity_date: string
          completed_cycles: number
          created_at: string
          id: string
          listening_seconds: number
          reading_seconds: number
          speaking_seconds: number
          total_study_seconds: number
          updated_at: string
          user_id: string
          words_seconds: number
          writing_seconds: number
          xp_earned: number
        }
        Insert: {
          activity_date: string
          completed_cycles?: number
          created_at?: string
          id?: string
          listening_seconds?: number
          reading_seconds?: number
          speaking_seconds?: number
          total_study_seconds?: number
          updated_at?: string
          user_id: string
          words_seconds?: number
          writing_seconds?: number
          xp_earned?: number
        }
        Update: {
          activity_date?: string
          completed_cycles?: number
          created_at?: string
          id?: string
          listening_seconds?: number
          reading_seconds?: number
          speaking_seconds?: number
          total_study_seconds?: number
          updated_at?: string
          user_id?: string
          words_seconds?: number
          writing_seconds?: number
          xp_earned?: number
        }
        Relationships: [
          {
            foreignKeyName: "daily_statistics_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dictionary_words: {
        Row: {
          audio_url: string | null
          created_at: string
          difficulty_level: string | null
          example_phrase: string | null
          id: string
          image_url: string | null
          normalized_word: string | null
          part_of_speech: string | null
          pronunciation: string | null
          simple_english_definition: string | null
          source: string
          word: string
          cefr_level: string | null
          topic: string | null
          example_phrases: string[]
          is_active: boolean
          updated_at: string
        }
        Insert: {
          audio_url?: string | null
          created_at?: string
          difficulty_level?: string | null
          example_phrase?: string | null
          id?: string
          image_url?: string | null
          normalized_word?: string | null
          part_of_speech?: string | null
          pronunciation?: string | null
          simple_english_definition?: string | null
          source?: string
          word: string
          cefr_level?: string | null
          topic?: string | null
          example_phrases?: string[]
          is_active?: boolean
          updated_at?: string
        }
        Update: {
          audio_url?: string | null
          created_at?: string
          difficulty_level?: string | null
          example_phrase?: string | null
          id?: string
          image_url?: string | null
          normalized_word?: string | null
          part_of_speech?: string | null
          pronunciation?: string | null
          simple_english_definition?: string | null
          source?: string
          word?: string
          cefr_level?: string | null
          topic?: string | null
          example_phrases?: string[]
          is_active?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      listening_clips: {
        Row: {
          created_at: string
          description: string
          difficulty_level: string
          duration_seconds: number
          id: string
          is_sample: boolean
          media_type: string
          media_url: string
          published: boolean
          source: string
          thumbnail_url: string | null
          title: string
          topic: string
          transcript: string
          vocabulary_references: string[]
        }
        Insert: {
          created_at?: string
          description?: string
          difficulty_level?: string
          duration_seconds: number
          id?: string
          is_sample?: boolean
          media_type: string
          media_url: string
          published?: boolean
          source: string
          thumbnail_url?: string | null
          title: string
          topic?: string
          transcript?: string
          vocabulary_references?: string[]
        }
        Update: {
          created_at?: string
          description?: string
          difficulty_level?: string
          duration_seconds?: number
          id?: string
          is_sample?: boolean
          media_type?: string
          media_url?: string
          published?: boolean
          source?: string
          thumbnail_url?: string | null
          title?: string
          topic?: string
          transcript?: string
          vocabulary_references?: string[]
        }
        Relationships: []
      }
      listening_days: {
        Row: {
          clips: Json
          created_at: string
          id: string
          study_date: string
          user_id: string
        }
        Insert: {
          clips: Json
          created_at?: string
          id?: string
          study_date: string
          user_id: string
        }
        Update: {
          clips?: Json
          created_at?: string
          id?: string
          study_date?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "listening_days_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      listening_progress: {
        Row: {
          clip_reference: string
          completed: boolean
          created_at: string
          day_id: string
          id: string
          notes: string
          position_seconds: number
          session_id: string
          session_step_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          clip_reference: string
          completed?: boolean
          created_at?: string
          day_id: string
          id?: string
          notes?: string
          position_seconds?: number
          session_id: string
          session_step_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          clip_reference?: string
          completed?: boolean
          created_at?: string
          day_id?: string
          id?: string
          notes?: string
          position_seconds?: number
          session_id?: string
          session_step_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "listening_progress_day_id_user_id_fkey"
            columns: ["day_id", "user_id"]
            isOneToOne: false
            referencedRelation: "listening_days"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "listening_progress_session_id_user_id_fkey"
            columns: ["session_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "listening_progress_session_step_id_user_id_fkey"
            columns: ["session_step_id", "user_id"]
            isOneToOne: false
            referencedRelation: "session_steps"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "listening_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      listening_words: {
        Row: {
          created_at: string
          id: string
          normalized_word: string | null
          note_id: string
          progress_id: string
          sentence_context: string
          study_date: string
          user_id: string
          user_word_created: boolean
          user_word_id: string | null
          word: string
        }
        Insert: {
          created_at?: string
          id?: string
          normalized_word?: string | null
          note_id: string
          progress_id: string
          sentence_context?: string
          study_date: string
          user_id: string
          user_word_created?: boolean
          user_word_id?: string | null
          word: string
        }
        Update: {
          created_at?: string
          id?: string
          normalized_word?: string | null
          note_id?: string
          progress_id?: string
          sentence_context?: string
          study_date?: string
          user_id?: string
          user_word_created?: boolean
          user_word_id?: string | null
          word?: string
        }
        Relationships: [
          {
            foreignKeyName: "listening_words_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listening_words_progress_id_user_id_fkey"
            columns: ["progress_id", "user_id"]
            isOneToOne: false
            referencedRelation: "listening_progress"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "listening_words_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listening_words_user_word_id_fkey"
            columns: ["user_word_id"]
            isOneToOne: false
            referencedRelation: "user_words"
            referencedColumns: ["id"]
          },
        ]
      }
      notes: {
        Row: {
          content: string
          created_at: string
          id: string
          note_type: string
          session_id: string | null
          session_step_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          note_type?: string
          session_id?: string | null
          session_step_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          note_type?: string
          session_id?: string | null
          session_step_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notes_session_id_user_id_fkey"
            columns: ["session_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "notes_session_step_id_user_id_fkey"
            columns: ["session_step_id", "user_id"]
            isOneToOne: false
            referencedRelation: "session_steps"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "notes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      phrase_reviews: {
        Row: {
          attempt_count: number
          created_at: string
          id: string
          phrase_id: string
          result: string | null
          review_stage: number
          reviewed_at: string | null
          scheduled_at: string
          user_id: string
        }
        Insert: {
          attempt_count?: number
          created_at?: string
          id?: string
          phrase_id: string
          result?: string | null
          review_stage: number
          reviewed_at?: string | null
          scheduled_at: string
          user_id: string
        }
        Update: {
          attempt_count?: number
          created_at?: string
          id?: string
          phrase_id?: string
          result?: string | null
          review_stage?: number
          reviewed_at?: string | null
          scheduled_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "phrase_reviews_phrase_id_user_id_fkey"
            columns: ["phrase_id", "user_id"]
            isOneToOne: false
            referencedRelation: "phrases"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      phrases: {
        Row: {
          audio_url: string | null
          created_at: string
          id: string
          last_reviewed_at: string | null
          learning_status: string
          mastered_at: string | null
          next_review_at: string | null
          normalized_phrase: string | null
          phrase_text: string
          source_id: string | null
          source_type: string
          target_word_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          audio_url?: string | null
          created_at?: string
          id?: string
          last_reviewed_at?: string | null
          learning_status?: string
          mastered_at?: string | null
          next_review_at?: string | null
          normalized_phrase?: string | null
          phrase_text: string
          source_id?: string | null
          source_type?: string
          target_word_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          audio_url?: string | null
          created_at?: string
          id?: string
          last_reviewed_at?: string | null
          learning_status?: string
          mastered_at?: string | null
          next_review_at?: string | null
          normalized_phrase?: string | null
          phrase_text?: string
          source_id?: string | null
          source_type?: string
          target_word_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "phrases_target_word_id_fkey"
            columns: ["target_word_id"]
            isOneToOne: false
            referencedRelation: "user_words"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "phrases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      reading_collections: {
        Row: {
          created_at: string
          exact_text: string
          id: string
          kind: string
          normalized_text: string | null
          note_id: string | null
          phrase_id: string | null
          progress_id: string
          sentence_context: string
          study_date: string
          target_word_id: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          exact_text: string
          id?: string
          kind: string
          normalized_text?: string | null
          note_id?: string | null
          phrase_id?: string | null
          progress_id: string
          sentence_context?: string
          study_date: string
          target_word_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          exact_text?: string
          id?: string
          kind?: string
          normalized_text?: string | null
          note_id?: string | null
          phrase_id?: string | null
          progress_id?: string
          sentence_context?: string
          study_date?: string
          target_word_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reading_collections_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reading_collections_phrase_id_user_id_fkey"
            columns: ["phrase_id", "user_id"]
            isOneToOne: false
            referencedRelation: "phrases"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "reading_collections_progress_id_user_id_fkey"
            columns: ["progress_id", "user_id"]
            isOneToOne: false
            referencedRelation: "reading_progress"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "reading_collections_target_word_id_fkey"
            columns: ["target_word_id"]
            isOneToOne: false
            referencedRelation: "user_words"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reading_collections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reading_events: {
        Row: {
          created_at: string
          event_type: string
          id: string
          progress_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          event_type: string
          id: string
          progress_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          progress_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reading_events_progress_id_user_id_fkey"
            columns: ["progress_id", "user_id"]
            isOneToOne: false
            referencedRelation: "reading_progress"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "reading_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reading_passages: {
        Row: {
          created_at: string
          description: string
          difficulty_level: string
          estimated_reading_seconds: number
          id: string
          image_url: string | null
          is_sample: boolean
          passage: string
          published: boolean
          source: string
          title: string
          topic: string
          vocabulary_references: Json
        }
        Insert: {
          created_at?: string
          description?: string
          difficulty_level?: string
          estimated_reading_seconds?: number
          id?: string
          image_url?: string | null
          is_sample?: boolean
          passage: string
          published?: boolean
          source: string
          title: string
          topic?: string
          vocabulary_references?: Json
        }
        Update: {
          created_at?: string
          description?: string
          difficulty_level?: string
          estimated_reading_seconds?: number
          id?: string
          image_url?: string | null
          is_sample?: boolean
          passage?: string
          published?: boolean
          source?: string
          title?: string
          topic?: string
          vocabulary_references?: Json
        }
        Relationships: []
      }
      reading_progress: {
        Row: {
          completed: boolean
          created_at: string
          id: string
          notes: string
          opened_at: string
          passage: Json
          read_again_attempts: number
          reading_ms: number
          session_id: string
          session_step_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          completed?: boolean
          created_at?: string
          id?: string
          notes?: string
          opened_at?: string
          passage: Json
          read_again_attempts?: number
          reading_ms?: number
          session_id: string
          session_step_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          completed?: boolean
          created_at?: string
          id?: string
          notes?: string
          opened_at?: string
          passage?: Json
          read_again_attempts?: number
          reading_ms?: number
          session_id?: string
          session_step_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reading_progress_session_id_user_id_fkey"
            columns: ["session_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "reading_progress_session_step_id_user_id_fkey"
            columns: ["session_step_id", "user_id"]
            isOneToOne: false
            referencedRelation: "session_steps"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "reading_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      session_steps: {
        Row: {
          actual_duration_seconds: number
          completed_at: string | null
          completion_order: number | null
          created_at: string
          cycle_number: number
          id: string
          planned_duration_seconds: number
          session_id: string
          started_at: string | null
          status: string
          step_type: string
          timer_elapsed_ms: number
          timer_notified_at: string | null
          timer_paused: boolean
          timer_started_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          actual_duration_seconds?: number
          completed_at?: string | null
          completion_order?: number | null
          created_at?: string
          cycle_number: number
          id?: string
          planned_duration_seconds: number
          session_id: string
          started_at?: string | null
          status?: string
          step_type: string
          timer_elapsed_ms?: number
          timer_notified_at?: string | null
          timer_paused?: boolean
          timer_started_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          actual_duration_seconds?: number
          completed_at?: string | null
          completion_order?: number | null
          created_at?: string
          cycle_number?: number
          id?: string
          planned_duration_seconds?: number
          session_id?: string
          started_at?: string | null
          status?: string
          step_type?: string
          timer_elapsed_ms?: number
          timer_notified_at?: string | null
          timer_paused?: boolean
          timer_started_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_steps_session_id_user_id_fkey"
            columns: ["session_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      sessions: {
        Row: {
          completed_at: string | null
          created_at: string
          id: string
          selected_cycles: number
          session_date: string
          started_at: string | null
          status: string
          total_actual_seconds: number
          updated_at: string
          user_id: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          id?: string
          selected_cycles?: number
          session_date?: string
          started_at?: string | null
          status?: string
          total_actual_seconds?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          id?: string
          selected_cycles?: number
          session_date?: string
          started_at?: string | null
          status?: string
          total_actual_seconds?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      speaking_logs: {
        Row: {
          created_at: string
          duration_seconds: number
          id: string
          retry_transcript: string | null
          session_id: string | null
          session_step_id: string | null
          spoken_word_count: number
          transcript: string
          unique_word_count: number
          user_id: string
          words_per_minute: number | null
          started_at: string | null
          ended_at: string | null
          transcript_source: string
        }
        Insert: {
          created_at?: string
          duration_seconds?: number
          id?: string
          retry_transcript?: string | null
          session_id?: string | null
          session_step_id?: string | null
          spoken_word_count?: number
          transcript?: string
          unique_word_count?: number
          user_id: string
          words_per_minute?: number | null
          started_at?: string | null
          ended_at?: string | null
          transcript_source?: string
        }
        Update: {
          created_at?: string
          duration_seconds?: number
          id?: string
          retry_transcript?: string | null
          session_id?: string | null
          session_step_id?: string | null
          spoken_word_count?: number
          transcript?: string
          unique_word_count?: number
          user_id?: string
          words_per_minute?: number | null
          started_at?: string | null
          ended_at?: string | null
          transcript_source?: string
        }
        Relationships: [
          {
            foreignKeyName: "speaking_logs_session_id_user_id_fkey"
            columns: ["session_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "speaking_logs_session_step_id_user_id_fkey"
            columns: ["session_step_id", "user_id"]
            isOneToOne: false
            referencedRelation: "session_steps"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "speaking_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_settings: {
        Row: {
          created_at: string
          daily_cycles: number
          id: string
          listening_duration: number
          notifications_enabled: boolean
          preferred_language: string
          reading_duration: number
          speaking_duration: number
          theme: string
          updated_at: string
          user_id: string
          words_duration: number
          writing_duration: number
        }
        Insert: {
          created_at?: string
          daily_cycles?: number
          id?: string
          listening_duration?: number
          notifications_enabled?: boolean
          preferred_language?: string
          reading_duration?: number
          speaking_duration?: number
          theme?: string
          updated_at?: string
          user_id: string
          words_duration?: number
          writing_duration?: number
        }
        Update: {
          created_at?: string
          daily_cycles?: number
          id?: string
          listening_duration?: number
          notifications_enabled?: boolean
          preferred_language?: string
          reading_duration?: number
          speaking_duration?: number
          theme?: string
          updated_at?: string
          user_id?: string
          words_duration?: number
          writing_duration?: number
        }
        Relationships: [
          {
            foreignKeyName: "user_settings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_words: {
        Row: {
          created_at: string
          dictionary_word_id: string | null
          first_seen_at: string
          id: string
          last_reviewed_at: string | null
          learning_status: string
          normalized_word: string | null
          source: string
          updated_at: string
          user_id: string
          word: string
          source_activity: string | null
          source_session_id: string | null
          context_text: string
          example_phrase: string | null
          example_status: string
        }
        Insert: {
          created_at?: string
          dictionary_word_id?: string | null
          first_seen_at?: string
          id?: string
          last_reviewed_at?: string | null
          learning_status?: string
          normalized_word?: string | null
          source?: string
          updated_at?: string
          user_id: string
          word: string
          source_activity?: string | null
          source_session_id?: string | null
          context_text?: string
          example_phrase?: string | null
          example_status?: string
        }
        Update: {
          created_at?: string
          dictionary_word_id?: string | null
          first_seen_at?: string
          id?: string
          last_reviewed_at?: string | null
          learning_status?: string
          normalized_word?: string | null
          source?: string
          updated_at?: string
          user_id?: string
          word?: string
          source_activity?: string | null
          source_session_id?: string | null
          context_text?: string
          example_phrase?: string | null
          example_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_words_dictionary_word_id_fkey"
            columns: ["dictionary_word_id"]
            isOneToOne: false
            referencedRelation: "dictionary_words"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_words_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      writing_submissions: {
        Row: {
          created_at: string
          id: string
          session_id: string | null
          session_step_id: string | null
          submitted_text: string
          topic: string | null
          user_id: string
          word_count: number
          status: string
          started_at: string | null
          submitted_at: string | null
          duration_seconds: number
        }
        Insert: {
          created_at?: string
          id?: string
          session_id?: string | null
          session_step_id?: string | null
          submitted_text: string
          topic?: string | null
          user_id: string
          word_count?: number
          status?: string
          started_at?: string | null
          submitted_at?: string | null
          duration_seconds?: number
        }
        Update: {
          created_at?: string
          id?: string
          session_id?: string | null
          session_step_id?: string | null
          submitted_text?: string
          topic?: string | null
          user_id?: string
          word_count?: number
          status?: string
          started_at?: string | null
          submitted_at?: string | null
          duration_seconds?: number
        }
        Relationships: [
          {
            foreignKeyName: "writing_submissions_session_id_user_id_fkey"
            columns: ["session_id", "user_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "writing_submissions_session_step_id_user_id_fkey"
            columns: ["session_step_id", "user_id"]
            isOneToOne: false
            referencedRelation: "session_steps"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "writing_submissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      import_dictionary_entries: {
        Args: { _dry_run?: boolean; _mode?: string; _records: Json }
        Returns: Json
      }
      is_dictionary_admin: { Args: never; Returns: boolean }
      collect_word_note: {
        Args: { _activity?: string; _context?: string; _step_id?: string; _word: string }
        Returns: Json
      }
      context_sentence: { Args: { _ctx: string; _word: string }; Returns: string }
      edit_user_word: {
        Args: { _example?: string; _example_source?: string; _id: string; _word?: string }
        Returns: Database["public"]["Tables"]["user_words"]["Row"]
      }
      remove_user_word: { Args: { _id: string }; Returns: undefined }
      save_general_note: {
        Args: { _content: string; _step_id: string }
        Returns: Database["public"]["Tables"]["notes"]["Row"]
      }
      collect_listening_word: {
        Args: { _context: string; _progress_id: string; _word: string }
        Returns: {
          created_at: string
          id: string
          normalized_word: string | null
          note_id: string
          progress_id: string
          sentence_context: string
          study_date: string
          user_id: string
          user_word_created: boolean
          user_word_id: string | null
          word: string
        }
        SetofOptions: {
          from: "*"
          to: "listening_words"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      collect_reading_item: {
        Args: {
          _context: string
          _kind: string
          _progress_id: string
          _target_word?: string
          _text: string
        }
        Returns: {
          created_at: string
          exact_text: string
          id: string
          kind: string
          normalized_text: string | null
          note_id: string | null
          phrase_id: string | null
          progress_id: string
          sentence_context: string
          study_date: string
          target_word_id: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "reading_collections"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      complete_learning_step: {
        Args: { _order: number; _seconds: number; _step_id: string }
        Returns: string
      }
      control_learning_timer: {
        Args: { _action: string; _step_id: string }
        Returns: {
          actual_duration_seconds: number
          completed_at: string | null
          completion_order: number | null
          created_at: string
          cycle_number: number
          id: string
          planned_duration_seconds: number
          session_id: string
          started_at: string | null
          status: string
          step_type: string
          timer_elapsed_ms: number
          timer_notified_at: string | null
          timer_paused: boolean
          timer_started_at: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "session_steps"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      prepare_listening_day: {
        Args: { _date: string; _samples: Json }
        Returns: {
          clips: Json
          created_at: string
          id: string
          study_date: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "listening_days"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      prepare_reading_step: {
        Args: { _sample: Json; _step_id: string }
        Returns: {
          completed: boolean
          created_at: string
          id: string
          notes: string
          opened_at: string
          passage: Json
          read_again_attempts: number
          reading_ms: number
          session_id: string
          session_step_id: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "reading_progress"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      recalculate_daily_statistics: {
        Args: { _day: string; _user_id: string }
        Returns: undefined
      }
      record_phrase_review: {
        Args: { _result: string; _review_id: string }
        Returns: string
      }
      remove_listening_word: { Args: { _id: string }; Returns: undefined }
      review_interval_days: { Args: { stage: number }; Returns: number }
      save_learning_phrase: {
        Args: { _target_word?: string; _text: string }
        Returns: string
      }
      save_reading_state: {
        Args: {
          _delta_ms: number
          _event_id: string
          _id: string
          _notes: string
          _review?: boolean
        }
        Returns: {
          completed: boolean
          created_at: string
          id: string
          notes: string
          opened_at: string
          passage: Json
          read_again_attempts: number
          reading_ms: number
          session_id: string
          session_step_id: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "reading_progress"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      start_learning_session: {
        Args: { _cycles: number; _request_id: string }
        Returns: string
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
    Enums: {},
  },
} as const
