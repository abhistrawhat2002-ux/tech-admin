export type AdminUser = {
  id: string
  email: string | null
  fullName: string
  createdAt: string
  eventCount: number
}

export type AdminUserPage = {
  items: AdminUser[]
  page: number
  pageSize: number
  hasMore: boolean
}

export type AdminUserRegistration = {
  id: string
  eventId: string
  eventTitle: string
  departmentName: string
  eventDate: string
  venue: string
  participantName: string
  participantPhone: string
  teamName: string | null
  academicCourse: string | null
  feeAmount: number
  status: string
  registeredAt: string
}

export type AdminUserDetails = {
  id: string
  email: string | null
  fullName: string
  createdAt: string
  profile: {
    yearOfStudy: string | null
    phone: string | null
  }
  registrations: AdminUserRegistration[]
}
