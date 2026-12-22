"use client"

import { useState } from "react"
import { GraduationCap } from "lucide-react"
import {
  TeacherQualificationSelect,
  TeacherSpecializationSelect,
} from "@/components/admin/teacher-qualification-select"
import {
  FormSheet,
  FormField,
  SHEET_INPUT_CLASS,
} from "@/components/admin/form-sheet"
import { Input } from "@/components/ui/input"
import { supabase } from "@/lib/supabase"
import { mintId } from "@/lib/mint-id"
import { useToast } from "@/components/ui/sonner"

interface AddTeacherSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}

export function AddTeacherSheet({ open, onOpenChange, onSuccess }: AddTeacherSheetProps) {
  const { toast } = useToast()
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [qualification, setQualification] = useState("")
  const [specialization, setSpecialization] = useState("")
  const [experience, setExperience] = useState("")
  const [salary, setSalary] = useState("")
  const [saving, setSaving] = useState(false)

  async function handleSubmit() {
    if (!fullName.trim() || !phone.trim()) {
      toast("Please fill in all required fields", { variant: "destructive" })
      return
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast("Enter a valid email address or leave it blank.", { variant: "destructive" })
      return
    }

    const years = experience ? Number(experience) : 0
    if (!Number.isSafeInteger(years) || years < 0) {
      toast("Experience must be a whole number of years", { variant: "destructive" })
      return
    }

    const monthlySalary = salary ? Number(salary) : null
    if (monthlySalary !== null && (!Number.isFinite(monthlySalary) || monthlySalary < 0)) {
      toast("Salary must be a valid non-negative amount", { variant: "destructive" })
      return
    }

    setSaving(true)
    const { error } = await supabase
      .from("teachers")
      .insert({
        id: mintId("TCH"),
        full_name: fullName.trim(),
        email: email.trim() || null,
        phone: phone.trim(),
        role: "Faculty",
        subjects: [],
        experience: years,
        qualification: qualification || null,
        specialization: specialization || null,
        salary: monthlySalary,
        status: "Active",
      })
      .select("id")
      .single()

    setSaving(false)

    if (error) {
      toast("Failed to add faculty: " + error.message, { variant: "destructive" })
      return
    }

    toast("Faculty added successfully", { variant: "success" })
    setFullName("")
    setEmail("")
    setPhone("")
    setQualification("")
    setSpecialization("")
    setExperience("")
    setSalary("")
    onOpenChange(false)
    onSuccess()
  }

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Add New Faculty"
      icon={GraduationCap}
      submitLabel={saving ? "Adding..." : "Add Faculty"}
      submitDisabled={saving}
      onSubmit={handleSubmit}
      contentClassName="w-full sm:max-w-2xl"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Full Name" htmlFor="fullName">
          <Input id="fullName" placeholder="Enter full name" className={SHEET_INPUT_CLASS} value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </FormField>
        <FormField label="Email (optional)" htmlFor="email">
          <Input id="email" type="email" placeholder="Enter email" className={SHEET_INPUT_CLASS} value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Phone" htmlFor="phone">
          <Input id="phone" type="tel" placeholder="Enter phone" className={SHEET_INPUT_CLASS} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </FormField>
        <TeacherQualificationSelect value={qualification} onChange={setQualification} />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TeacherSpecializationSelect value={specialization} onChange={setSpecialization} />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Experience (years)" htmlFor="experience">
          <Input
            id="experience"
            type="number"
            min="0"
            step="1"
            placeholder="Enter years of experience"
            className={SHEET_INPUT_CLASS}
            value={experience}
            onChange={(e) => setExperience(e.target.value)}
          />
        </FormField>
        <FormField label="Monthly Salary" htmlFor="salary">
          <Input id="salary" type="number" min="0" step="0.01" placeholder="Enter salary" className={SHEET_INPUT_CLASS} value={salary} onChange={(e) => setSalary(e.target.value)} />
        </FormField>
      </div>
    </FormSheet>
  )
}
