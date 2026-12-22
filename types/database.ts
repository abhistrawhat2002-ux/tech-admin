export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      branches: {
        Row: {
          id: string
          name: string
          tag: string | null
          address: string
          city: string
          note: string | null
          is_primary: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          name: string
          tag?: string | null
          address: string
          city: string
          note?: string | null
          is_primary?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          tag?: string | null
          address?: string
          city?: string
          note?: string | null
          is_primary?: boolean
          created_at?: string
          updated_at?: string
        }
      }
      courses: {
        Row: {
          id: string
          slug: string
          name: string
          short_name: string
          duration: string
          type: "long-term" | "short-term"
          description: string
          full_description: string
          topics: string[]
          fees: string
          fee_numeric: number
          eligibility: string
          certification: string
          certifications: string[]
          certification_body: string
          popular: boolean
          highlights: string[]
          career_opportunities: string[]
          tools: string[]
          schedule: string
          batch_size: string
          rating: number
          completion_rate: number
          next_batch: string | null
          status: "active" | "upcoming" | "full"
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          slug: string
          name: string
          short_name: string
          duration: string
          type: "long-term" | "short-term"
          description: string
          full_description: string
          topics?: string[]
          fees: string
          fee_numeric?: number
          eligibility: string
          certification: string
          certifications?: string[]
          certification_body: string
          popular?: boolean
          highlights?: string[]
          career_opportunities?: string[]
          tools?: string[]
          schedule: string
          batch_size: string
          rating?: number
          completion_rate?: number
          next_batch?: string | null
          status?: "active" | "upcoming" | "full"
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          slug?: string
          name?: string
          short_name?: string
          duration?: string
          type?: "long-term" | "short-term"
          description?: string
          full_description?: string
          topics?: string[]
          fees?: string
          fee_numeric?: number
          eligibility?: string
          certification?: string
          certifications?: string[]
          certification_body?: string
          popular?: boolean
          highlights?: string[]
          career_opportunities?: string[]
          tools?: string[]
          schedule?: string
          batch_size?: string
          rating?: number
          completion_rate?: number
          next_batch?: string | null
          status?: "active" | "upcoming" | "full"
          created_at?: string
          updated_at?: string
        }
      }
      students: {
        Row: {
          id: string
          user_id: string | null
          full_name: string
          email: string | null
          phone: string
          date_of_birth: string | null
          gender: "male" | "female" | "other" | null
          address: string | null
          branch_id: string | null
          course_slug: string | null
          enrollment_date: string | null
          batch_time: string | null
          status: "Active" | "Inactive" | "Pending" | null
          father_name: string | null
          father_phone: string | null
          mother_name: string | null
          profile_photo: string | null
          is_legacy_import: boolean
          legacy_original_id: string | null
          legacy_course_label: string | null
          legacy_branch_label: string | null
          legacy_enrollment_time: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          user_id?: string | null
          full_name: string
          email?: string | null
          phone: string
          date_of_birth?: string | null
          gender?: "male" | "female" | "other" | null
          address?: string | null
          branch_id?: string | null
          course_slug?: string | null
          enrollment_date?: string | null
          batch_time?: string | null
          status?: "Active" | "Inactive" | "Pending" | null
          father_name?: string | null
          father_phone?: string | null
          mother_name?: string | null
          profile_photo?: string | null
          is_legacy_import?: boolean
          legacy_original_id?: string | null
          legacy_course_label?: string | null
          legacy_branch_label?: string | null
          legacy_enrollment_time?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          user_id?: string | null
          full_name?: string
          email?: string | null
          phone?: string
          date_of_birth?: string | null
          gender?: "male" | "female" | "other" | null
          address?: string | null
          branch_id?: string | null
          course_slug?: string | null
          enrollment_date?: string | null
          batch_time?: string | null
          status?: "Active" | "Inactive" | "Pending" | null
          father_name?: string | null
          father_phone?: string | null
          mother_name?: string | null
          profile_photo?: string | null
          is_legacy_import?: boolean
          legacy_original_id?: string | null
          legacy_course_label?: string | null
          legacy_branch_label?: string | null
          legacy_enrollment_time?: string | null
          created_at?: string
          updated_at?: string
        }
      }
      old_students: {
        Row: {
          id: string
          full_name: string
          phone: string
          father_name: string | null
          father_phone: string | null
          course_slug: string | null
          enrollment_date: string | null
          start_date: string | null
          end_date: string | null
          certificate_issued_date: string | null
          status: "Active" | "Inactive" | "Pending" | null
          user_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          full_name: string
          phone: string
          father_name?: string | null
          father_phone?: string | null
          course_slug?: string | null
          enrollment_date?: string | null
          start_date?: string | null
          end_date?: string | null
          certificate_issued_date?: string | null
          status?: "Active" | "Inactive" | "Pending" | null
          user_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          full_name?: string
          phone?: string
          father_name?: string | null
          father_phone?: string | null
          course_slug?: string | null
          enrollment_date?: string | null
          start_date?: string | null
          end_date?: string | null
          certificate_issued_date?: string | null
          status?: "Active" | "Inactive" | "Pending" | null
          user_id?: string | null
          created_at?: string
          updated_at?: string
        }
      }
      student_legacy: {
        Row: {
          id: number
          original_id: string | null
          first_name: string | null
          sur_name: string | null
          father_name: string | null
          branch_id: string | null
          mobile_no: string | null
          long_course: string | null
          short_course: string | null
          enrollment_time: string | null
          raw_branch_s: string | null
          raw_long_s: string | null
          raw_short_s: string | null
          first_name_s: string | null
          sur_name_s: string | null
          father_name_s: string | null
          branch_s: string | null
          mobile_no_s: string | null
          long_s: string | null
          short_s: string | null
          time_s: string | null
          student_id: string | null
          created_at: string
        }
        Insert: {
          id?: number
          original_id?: string | null
          first_name?: string | null
          sur_name?: string | null
          father_name?: string | null
          branch_id?: string | null
          mobile_no?: string | null
          long_course?: string | null
          short_course?: string | null
          enrollment_time?: string | null
          raw_branch_s?: string | null
          raw_long_s?: string | null
          raw_short_s?: string | null
          first_name_s?: string | null
          sur_name_s?: string | null
          father_name_s?: string | null
          branch_s?: string | null
          mobile_no_s?: string | null
          long_s?: string | null
          short_s?: string | null
          time_s?: string | null
          student_id?: string | null
          created_at?: string
        }
        Update: {
          id?: number
          original_id?: string | null
          first_name?: string | null
          sur_name?: string | null
          father_name?: string | null
          branch_id?: string | null
          mobile_no?: string | null
          long_course?: string | null
          short_course?: string | null
          enrollment_time?: string | null
          raw_branch_s?: string | null
          raw_long_s?: string | null
          raw_short_s?: string | null
          first_name_s?: string | null
          sur_name_s?: string | null
          father_name_s?: string | null
          branch_s?: string | null
          mobile_no_s?: string | null
          long_s?: string | null
          short_s?: string | null
          time_s?: string | null
          student_id?: string | null
          created_at?: string
        }
      }
      teachers: {
        Row: {
          id: string
          user_id: string | null
          full_name: string
          email: string | null
          phone: string
          role: string
          branch_id: string | null
          subjects: string[]
          experience: number
          qualification: string | null
          specialization: string | null
          salary: number | null
          status: "Active" | "On Leave"
          profile_photo: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          user_id?: string | null
          full_name: string
          email?: string | null
          phone: string
          role: string
          branch_id?: string | null
          subjects?: string[]
          experience?: number
          qualification?: string | null
          specialization?: string | null
          salary?: number | null
          status?: "Active" | "On Leave"
          profile_photo?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          user_id?: string | null
          full_name?: string
          email?: string | null
          phone?: string
          role?: string
          branch_id?: string | null
          subjects?: string[]
          experience?: number
          qualification?: string | null
          specialization?: string | null
          salary?: number | null
          status?: "Active" | "On Leave"
          profile_photo?: string | null
          created_at?: string
          updated_at?: string
        }
      }
      admins: {
        Row: {
          id: string
          user_id: string | null
          full_name: string
          email: string
          phone: string | null
          branch_id: string | null
          role: string
          bio: string | null
          profile_photo: string | null
          admin_code: string | null
          status: string
          notify_email: boolean
          notify_sms: boolean
          notify_whatsapp: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id?: string | null
          full_name: string
          email: string
          phone?: string | null
          branch_id?: string | null
          role?: string
          bio?: string | null
          profile_photo?: string | null
          admin_code?: string | null
          status?: string
          notify_email?: boolean
          notify_sms?: boolean
          notify_whatsapp?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          user_id?: string | null
          full_name?: string
          email?: string
          phone?: string | null
          branch_id?: string | null
          role?: string
          bio?: string | null
          profile_photo?: string | null
          admin_code?: string | null
          status?: string
          notify_email?: boolean
          notify_sms?: boolean
          notify_whatsapp?: boolean
          created_at?: string
          updated_at?: string
        }
      }
      fees: {
        Row: {
          id: string
          receipt_serial: number
          student_id: string
          course_slug: string | null
          original_fee: number
          discount_amount: number
          total_fee: number
          paid_amount: number
          pending_amount: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          student_id: string
          course_slug?: string | null
          original_fee?: number
          discount_amount?: number
          total_fee: number
          paid_amount?: number
          pending_amount?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          student_id?: string
          course_slug?: string | null
          original_fee?: number
          discount_amount?: number
          total_fee?: number
          paid_amount?: number
          pending_amount?: number
          created_at?: string
          updated_at?: string
        }
      }
      fee_installments: {
        Row: {
          id: string
          statement_serial: number
          fee_id: string
          label: string
          amount: number
          due_date: string
          paid_date: string | null
          status: string
          created_at: string
        }
        Insert: {
          id?: string
          statement_serial?: number
          fee_id: string
          label: string
          amount: number
          due_date: string
          paid_date?: string | null
          status?: string
          created_at?: string
        }
        Update: {
          id?: string
          statement_serial?: number
          fee_id?: string
          label?: string
          amount?: number
          due_date?: string
          paid_date?: string | null
          status?: string
          created_at?: string
        }
      }
      fee_extras: {
        Row: {
          id: string
          fee_id: string
          label: string
          amount: number
          status: string
          created_at: string
        }
        Insert: {
          id?: string
          fee_id: string
          label: string
          amount: number
          status?: string
          created_at?: string
        }
        Update: {
          id?: string
          fee_id?: string
          label?: string
          amount?: number
          status?: string
          created_at?: string
        }
      }
      payments: {
        Row: {
          id: string
          student_id: string
          student_name: string
          course_slug: string | null
          amount: number
          payment_date: string
          method: string
          status: "Paid" | "Pending" | "Partial" | "Overdue" | "Rejected"
          receipt_no: string | null
          description: string | null
          branch_id: string | null
          installment_id: string | null
          created_at: string
        }
        Insert: {
          id: string
          receipt_serial?: number
          student_id: string
          student_name: string
          course_slug?: string | null
          amount: number
          payment_date: string
          method: string
          status?: "Paid" | "Pending" | "Partial" | "Overdue" | "Rejected"
          receipt_no?: string | null
          description?: string | null
          branch_id?: string | null
          installment_id?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          receipt_serial?: number
          student_id?: string
          student_name?: string
          course_slug?: string | null
          amount?: number
          payment_date?: string
          method?: string
          status?: "Paid" | "Pending" | "Partial" | "Overdue" | "Rejected"
          receipt_no?: string | null
          description?: string | null
          branch_id?: string | null
          installment_id?: string | null
          created_at?: string
        }
      }
      certificates: {
        Row: {
          id: string
          student_id: string
          student_name: string
          course_slug: string | null
          name: string
          type: "Completion" | "Proficiency" | "Module"
          issued_date: string | null
          credential_id: string | null
          guardian_name: string | null
          course_start_date: string | null
          course_end_date: string | null
          division: string | null
          issued_by: string | null
          printable_snapshot: string | null
          branch_id: string | null
          status: "Issued" | "Pending" | "Rejected" | "Processing" | "Requested"
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          student_id: string
          student_name: string
          course_slug?: string | null
          name: string
          type: "Completion" | "Proficiency" | "Module"
          issued_date?: string | null
          credential_id?: string | null
          guardian_name?: string | null
          course_start_date?: string | null
          course_end_date?: string | null
          division?: string | null
          issued_by?: string | null
          printable_snapshot?: string | null
          branch_id?: string | null
          status?: "Issued" | "Pending" | "Rejected" | "Processing" | "Requested"
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          student_id?: string
          student_name?: string
          course_slug?: string | null
          name?: string
          type?: "Completion" | "Proficiency" | "Module"
          issued_date?: string | null
          credential_id?: string | null
          guardian_name?: string | null
          course_start_date?: string | null
          course_end_date?: string | null
          division?: string | null
          issued_by?: string | null
          printable_snapshot?: string | null
          branch_id?: string | null
          status?: "Issued" | "Pending" | "Rejected" | "Processing" | "Requested"
          created_at?: string
          updated_at?: string
        }
      }
      videos: {
        Row: {
          id: string
          title: string
          url: string | null
          course_slug: string | null
          duration: string | null
          views: number
          uploaded_by: string | null
          upload_date: string
          status: "Published" | "Draft" | "Processing"
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          title: string
          url?: string | null
          course_slug?: string | null
          duration?: string | null
          views?: number
          uploaded_by?: string | null
          upload_date?: string
          status?: "Published" | "Draft" | "Processing"
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          title?: string
          url?: string | null
          course_slug?: string | null
          duration?: string | null
          views?: number
          uploaded_by?: string | null
          upload_date?: string
          status?: "Published" | "Draft" | "Processing"
          created_at?: string
          updated_at?: string
        }
      }
      transactions: {
        Row: {
          id: string
          date: string
          description: string
          category: string
          amount: number
          type: "income" | "expense"
          branch_id: string | null
          teacher_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          date: string
          description: string
          category: string
          amount: number
          type: "income" | "expense"
          branch_id?: string | null
          teacher_id?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          date?: string
          description?: string
          category?: string
          amount?: number
          type?: "income" | "expense"
          branch_id?: string | null
          teacher_id?: string | null
          created_at?: string
        }
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      /**
       * Creates a student, one fees row and fee_installments row per course, and
       * a pending payments row, in a single transaction. Prices courses from
       * courses.fee_numeric and records an optional discount snapshot. Added by
       * supabase.sql; service_role only.
       */
      register_student: {
        Args: {
          p_user_id: string
          p_full_name: string
          p_email: string
          p_phone: string
          p_father_name: string
          p_father_phone: string | null
          p_course_slugs: string[]
          p_present_status: string
          p_signature: string
          p_payment_method: string
          p_payment_description: string
          /** One figure of the caller's own, up to the fee. Never split. */
          p_payment_amount?: number | null
          p_total_fee_override?: number | null
          p_discount_amount?: number
          p_enrollment_date?: string
        }
        Returns: {
          student_id: string
          payment_id: string
          total_fee: number
        }[]
      }
      enroll_student_in_course: {
        Args: {
          p_course_slug: string
          p_user_id?: string | null
          p_student_id?: string | null
          p_total_fee_override?: number | null
          /** At most 3 amounts of the caller's own, adding up to the course fee. */
          p_installment_amounts?: number[] | null
          /** One figure of the caller's own, up to the fee. Never split. */
          p_payment_amount?: number | null
          p_payment_method?: string
          p_payment_reference?: string
          p_verified_by?: string
          p_student_claim_amount?: number | null
        }
        Returns: {
          fee_id: string
          course_slug: string
          total_fee: number
        }[]
      }
      add_student_fee_installment: {
        Args: {
          p_student_id: string
          p_fee_id: string
          p_split_from_installment_id: string
          p_amount: number
          p_label: string
          p_due_date: string
        }
        Returns: {
          new_installment_id: string
          new_installment_label: string
          remaining_source_amount: number
        }[]
      }
      /**
       * A student's claim for one amount against one course fee. The figure is
       * entirely their own and moves no balance until an admin verifies it, so a
       * student asserting they paid is never the same as the institute agreeing.
       */
      submit_fee_payment: {
        Args: {
          p_user_id: string
          p_fee_id: string
          p_amount: number
          p_method: string
          p_reference: string
        }
        Returns: {
          payment_id: string
          amount: number
          installment_label: string
        }[]
      }
      /**
       * Records one figure against a course fee and settles the linked
       * installments and fee balance in the same transaction, oldest schedule
       * line first. The admin-side counterpart to submit_fee_payment(), and the
       * only path that handles a part payment: the caller's number is what lands
       * on the ledger, and the lines it crosses are bookkeeping rather than a
       * division. Reached through /api/installments/collect.
       */
      record_fee_payment: {
        Args: {
          p_fee_id: string
          p_amount: number
          p_method: string
          p_description: string
          p_status: "Paid" | "Pending"
          p_receipt_no: string | null
          p_verified_by?: string | null
        }
        Returns: {
          payment_id: string
          installment_id: string
          installment_label: string
          amount: number
        }[]
      }
      /**
       * record_fee_payment() with a date the administrator chose, for a receipt
       * handed over on a day other than today. Same settlement rules; the date
       * cannot be in the future or predate the fee it pays. Reached through
       * /api/installments/collect.
       */
      record_fee_payment_at: {
        Args: {
          p_fee_id: string
          p_amount: number
          p_method: string
          p_description: string
          p_status: "Paid" | "Pending"
          p_receipt_no: string | null
          p_verified_by: string | null
          p_payment_date: string | null
        }
        Returns: {
          payment_id: string
          installment_id: string
          installment_label: string
          amount: number
        }[]
      }
    }
    Enums: {
      course_type: "long-term" | "short-term"
      course_status: "active" | "upcoming" | "full"
      student_status: "Active" | "Inactive" | "Pending"
      gender_type: "male" | "female" | "other"
      teacher_status: "Active" | "On Leave"
      payment_status: "Paid" | "Pending" | "Partial" | "Overdue" | "Rejected"
      attendance_status: "Present" | "Absent" | "Late" | "Leave"
      certificate_status: "Issued" | "Pending" | "Rejected" | "Processing" | "Requested"
      certificate_type: "Completion" | "Proficiency" | "Module"
      video_status: "Published" | "Draft" | "Processing"
      announcement_priority: "high" | "medium" | "low"
      transaction_type: "income" | "expense"
      qualification_type: "B.Tech" | "M.Tech" | "MCA" | "M.Sc" | "PhD" | "Others"
      specialization_type: "Java" | "Python" | "Web Development" | "Database" | "Networking" | "MS-Office"
      experience_range: "0-1" | "1-3" | "3-5" | "5-10" | "10+"
      eligibility_type: "10th" | "12th" | "graduate" | "any"
    }
  }
}
