import { useRef, useState } from 'react'
import { Copy, UserRoundPlus } from 'lucide-react'
import { Form, fullDate, Modal, useStudio } from './common'

export function InvitationList() {
  const { data, open } = useStudio()
  return (
    <section className="panel invitations">
      <div className="bar wrap">
        <h2>Invitations</h2>
        {data.user.id === 2 && <button className="secondary small" onClick={() => open('invite', { colleague: true })}>Invite therapist</button>}
        <button className="secondary small" onClick={() => open('invite')}>
          <UserRoundPlus /> Invite patient
        </button>
      </div>
      {data.pendingInvitations?.length ? (
        <ul>
          {data.pendingInvitations.map((invite) => (
            <li key={invite.id} className="bar wrap">
              <div>
                <strong>{invite.label}</strong>
                <small>Expires {fullDate(invite.expires)} IST</small>
              </div>
              <button
                className="link danger"
                aria-label={'Revoke invitation for ' + invite.label}
                onClick={() => open('revokeinvite', invite)}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>No pending invitations.</p>
      )}
    </section>
  )
}

export function InvitePatient({ colleague = false }) {
  const { close, save } = useStudio()
  const [invitation, setInvitation] = useState(null)
  const [feedback, setFeedback] = useState('')
  const linkInput = useRef()
  const link = invitation
    ? location.origin + '/?activate=1#code=' + encodeURIComponent(invitation.code)
    : ''

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      setFeedback('Invitation link copied.')
    } catch {
      linkInput.current.focus()
      linkInput.current.select()
      setFeedback('The invitation link is selected. Use your device’s copy action.')
    }
  }

  return (
    <Modal title={invitation ? 'Invitation ready' : colleague ? 'Invite therapist' : 'Invite patient'} close={close}>
      {invitation ? (
        <div className="stack">
          <p>
            Share this link privately with your {colleague ? 'colleague' : 'patient'}. They can use it once before{' '}
            {fullDate(invitation.expires)} IST.
          </p>
          <label>
            Invitation link
            <input ref={linkInput} readOnly value={link} onFocus={(e) => e.target.select()} />
          </label>
          <button className="secondary" onClick={copyLink}>
            <Copy /> Copy invitation link
          </button>
          {feedback && <p role="status">{feedback}</p>}
          <label>
            Invitation code
            <input
              readOnly
              value={invitation.code.match(/.{1,4}/g).join('-')}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <small>
            Copy the link or code before closing. You can revoke an unused invitation from Patients.
          </small>
          <button className="primary" onClick={close}>
            Done
          </button>
        </div>
      ) : (
        <Form
          label="Create invitation"
          submit={async ({ label }) => {
            const issued = await save('invite', { label: label.trim(), role: colleague ? 'therapist' : 'patient' })
            if (!issued?.code)
              throw new Error(
                'The invitation could not be displayed. Check your pending invitations.',
              )
            setInvitation(issued)
          }}
        >
          <label>
            {colleague ? 'Therapist name or reference' : 'Patient name or reference'}
            <input name="label" required pattern=".*\S.*" maxLength="60" autoComplete="off" />
          </label>
          <p className="muted">
            This reference appears only in your invitation list. The recipient chooses their own name
            when they join.
          </p>
        </Form>
      )}
    </Modal>
  )
}

export function RevokeInvitation({ invitation }) {
  const { close, save } = useStudio()
  return (
    <Modal title="Revoke invitation" close={close}>
      <Form
        label="Revoke invitation"
        submit={async () => {
          await save('revokeinvite', { id: invitation.id }, 'Invitation revoked')
          close()
        }}
      >
        <p>
          Revoke the invitation for <strong>{invitation.label}</strong>? Its link and code will stop
          working.
        </p>
      </Form>
    </Modal>
  )
}
