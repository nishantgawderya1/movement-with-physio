import { ProfilePage as Settings } from '../../studio/src/home.jsx'
import { useStudio } from '../../studio/src/common.jsx'
import { GoogleAccess } from './google.jsx'

export { Messages, Profile } from '../../studio/src/home.jsx'
export { PatientHome } from './patient-home.jsx'
export { TherapistHome } from './therapist-home.jsx'

export function ProfilePage(props) {
  const { data } = useStudio()
  return <Settings {...props} googleAccess={<GoogleAccess mode="link" linked={data.user.googleLinked} />} />
}
