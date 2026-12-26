import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import '../../styles/onboarding.css';
import IdentityStep from './IdentityStep';
import MobileStep from './MobileStep';
import CompanyStep from './CompanyStep';
import ReviewStep from './ReviewStep';
import ResumeStep from './ResumeStep';
import OtpStep from './OtpStep';
import { errMsg } from './fieldUtils';
import { enrollCurrentDevice } from '../../services/deviceEnrollmentService';
import { beginClientSession } from '../../services/clientSession';
import { draftStore, onboardingApi } from '../../services/onboardingApi';
import { beginCriticalOperation, endCriticalOperation } from '../../services/sessionActivityService';
import {
  STEP_LABELS,
  STEP_NUMBER,
  type DraftSnapshot,
  type IssuedChallenge,
  type OnboardingStep,
  type OtpChallenge,
  type OtpChannel,
} from '../../types/onboarding';
import {
  ONBOARDING_APPROVAL_REQUIRES_KEY,
  secureLocalStorageGet,
} from '../../services/apiClient';

type View = OnboardingStep | 'loading' | 'resume-email' | 'resume-otp';
type Notice = { kind: 'info' | 'error'; text: string };
type ResumeRef = { draftId?: string; email?: string; emailMasked?: string };
type State = {
  view: View;
  draft: DraftSnapshot | null;
  challenge: IssuedChallenge | null;
  notice: Notice | null;
  resume: ResumeRef;
};
type Action =
  | {
      type: 'go';
      view: View;
      draft?: DraftSnapshot | null;
      challenge?: IssuedChallenge | null;
      notice?: Notice | null;
    }
  | { type: 'challenge'; challenge: IssuedChallenge }
  | { type: 'resume'; resume: ResumeRef };

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'go':
      return {
        ...s,
        view: a.view,
        draft: a.draft === undefined ? s.draft : a.draft,
        challenge: a.challenge ?? null,
        notice: a.notice ?? null,
      };
    case 'challenge':
      return { ...s, challenge: a.challenge };
    case 'resume':
      return { ...s, resume: a.resume };
  }
}

const issued = (c: OtpChallenge): IssuedChallenge => ({
  ...c,
  issuedAt: Date.now(),
});

function copy(view: View, masked: string): { title: string; intro: string } {
  switch (view) {
    case 'identity':
      return {
        title: 'Create your account',
        intro:
          "Start with your own details. You'll add your company after verifying your email and mobile number.",
      };
    case 'verify-email':
      return {
        title: 'Verify your email',
        intro: `Enter the 6-digit code we sent to ${masked}.`,
      };
    case 'mobile':
      return {
        title: 'Add your mobile number',
        intro: "We'll confirm it with a code by SMS.",
      };
    case 'verify-mobile':
      return {
        title: 'Verify your mobile number',
        intro: `Enter the 6-digit code we sent by SMS to ${masked}.`,
      };
    case 'company':
      return {
        title: 'Company details',
        intro:
          'We use these to verify your establishment for WPS and MoHRE services.',
      };
    case 'review':
      return {
        title: 'Review and submit',
        intro: 'Check your details before sending them for verification.',
      };
    case 'submitted':
      return {
        title: 'Registration submitted',
        intro: "We're verifying your establishment.",
      };
    case 'resume-email':
      return {
        title: 'Continue your registration',
        intro: 'Confirm your email to pick up where you left off.',
      };
    case 'resume-otp':
      return {
        title: 'Confirm it is you',
        intro: `Enter the 6-digit code we sent to ${masked}.`,
      };
    default:
      return {
        title: 'Loading',
        intro: 'Looking for your saved registration…',
      };
  }
}

export default function OnboardingWizard({
  onExit,
}: {
  onExit: (message?: string) => void;
}) {
  const [state, dispatch] = useReducer(
    reducer,
    undefined,
    (): State => ({
      view: 'loading',
      draft: null,
      challenge: null,
      notice: null,
      resume: {},
    })
  );
  const { view, draft, challenge, notice, resume } = state;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const prevView = useRef(view);
  const [approvalFlag, setApprovalFlag] = useState(false);

  useEffect(() => {
    beginClientSession('onboarding');
    let live = true;
    void secureLocalStorageGet(ONBOARDING_APPROVAL_REQUIRES_KEY)
      .then((value) => {
        if (live) setApprovalFlag(value === 'true');
      })
      .catch(() => {
        if (live) setApprovalFlag(false);
      });
    return () => {
      live = false;
    };
  }, []);

  // Move focus to the heading whenever the step changes (screen readers + keyboard).
  useEffect(() => {
    if (prevView.current !== view) {
      prevView.current = view;
      headingRef.current?.focus();
    }
  }, [view]);

  // Returning user: a draft id exists locally, so offer to resume it.
  useEffect(() => {
    let live = true;
    void draftStore
      .read()
      .then(async (id) => {
        if (!live) return;
        if (!id) {
          dispatch({ type: 'go', view: 'identity' });
          return;
        }
        const hint = await onboardingApi.getDraftHint(id);
        if (!live) return;
        if (hint) {
          dispatch({
            type: 'resume',
            resume: { draftId: id, emailMasked: hint.emailMasked },
          });
          dispatch({ type: 'go', view: 'resume-email' });
        } else {
          await onboardingApi.discardDraft(id);
          await draftStore.clear();
          dispatch({ type: 'go', view: 'identity' });
        }
      })
      .catch(() => live && dispatch({ type: 'go', view: 'identity' }));
    return () => {
      live = false;
    };
  }, []);

  /** Opens the first incomplete step; sends an OTP when that step needs one. */
  const enter = useCallback(async (d: DraftSnapshot, notice?: Notice) => {
    const v = d.step;
    if (v === 'verify-email' || v === 'verify-mobile') {
      try {
        const c = await onboardingApi.sendOtp({
          draftId: d.draftId,
          channel: v === 'verify-email' ? 'email' : 'phone',
        });
        dispatch({
          type: 'go',
          view: v,
          draft: d,
          challenge: issued(c),
          notice,
        });
      } catch (e) {
        dispatch({
          type: 'go',
          view: v,
          draft: d,
          notice: { kind: 'error', text: errMsg(e) },
        });
      }
      return;
    }
    if (v === 'submitted') await draftStore.clear();
    dispatch({ type: 'go', view: v, draft: d, notice });
  }, []);

  const verify = (channel: OtpChannel) => async (code: string) => {
    await enter(
      await onboardingApi.verifyOtp({
        draftId: draft!.draftId,
        channel,
        code,
        requestId: challenge?.requestId,
      })
    );
  };
  const resend = (channel: OtpChannel) => async () => {
    const c = await onboardingApi.sendOtp({ draftId: draft!.draftId, channel });
    dispatch({ type: 'challenge', challenge: issued(c) });
  };

  const requestResume = async (email?: string) => {
    const ref = { ...resume, ...(email ? { email } : {}) };
    const c = await onboardingApi.requestResume({
      draftId: ref.draftId,
      email: ref.email,
    });
    dispatch({
      type: 'resume',
      resume: { ...ref, emailMasked: c.destinationMasked },
    });
    dispatch({ type: 'go', view: 'resume-otp', challenge: issued(c) });
  };
  const resendResume = async () => {
    const c = await onboardingApi.requestResume({
      draftId: resume.draftId,
      email: resume.email,
    });
    dispatch({ type: 'challenge', challenge: issued(c) });
  };
  const verifyResume = async (code: string) => {
    const d = await onboardingApi.verifyResume({
      draftId: resume.draftId,
      email: resume.email,
      code,
      requestId: challenge?.requestId,
    });
    await draftStore.write(d.draftId);
    await enter(d, {
      kind: 'info',
      text: `Welcome back. Continuing from step ${STEP_NUMBER[d.step]} of ${STEP_LABELS.length}.`,
    });
  };
  const startOver = async () => {
    const id = resume.draftId;
    await draftStore.clear();
    if (id) await onboardingApi.discardDraft(id).catch(() => undefined);
    dispatch({ type: 'resume', resume: {} });
    dispatch({ type: 'go', view: 'identity', draft: null });
  };

  const masked =
    challenge?.destinationMasked ??
    resume.emailMasked ??
    'your registered contact';
  const { title, intro } = copy(view, masked);
  const stepNo = view in STEP_NUMBER ? STEP_NUMBER[view as OnboardingStep] : 0;
  const showProgress = stepNo > 0 && view !== 'submitted';
  const canLeave =
    view === 'identity' || view === 'resume-email' || view === 'loading';

  return (
    <div className="wizard">
      {canLeave && (
        <button className="back-link" type="button" onClick={() => onExit()}>
          <ChevronLeft size={17} /> Back to login
        </button>
      )}

      {showProgress && (
        <div
          className="wiz-progress"
          role="progressbar"
          aria-label="Registration progress"
          aria-valuemin={1}
          aria-valuemax={STEP_LABELS.length}
          aria-valuenow={stepNo}
          aria-valuetext={`Step ${stepNo} of ${STEP_LABELS.length}: ${STEP_LABELS[stepNo - 1]}`}
        >
          <div className="wiz-segments">
            {STEP_LABELS.map((_, i) => (
              <span
                key={i}
                className={
                  i + 1 < stepNo
                    ? 'is-done'
                    : i + 1 === stepNo
                      ? 'is-current'
                      : ''
                }
              />
            ))}
          </div>
          <p className="wiz-progress-text">
            Step {stepNo} of {STEP_LABELS.length}: {STEP_LABELS[stepNo - 1]}
          </p>
        </div>
      )}

      <h1 className="auth-heading wiz-heading" tabIndex={-1} ref={headingRef}>
        {title}
      </h1>
      <p className="intro">{intro}</p>

      {notice && (
        <p
          className={`form-message${notice.kind === 'error' ? ' is-error' : ''}`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </p>
      )}

      {view === 'loading' && (
        <p className="wiz-helper" role="status">
          Loading…
        </p>
      )}
      {view === 'identity' && (
        <IdentityStep onCreated={enter} onResume={requestResume} />
      )}
      {view === 'resume-email' && (
        <ResumeStep
          emailMasked={resume.emailMasked}
          onRequest={requestResume}
          onStartOver={resume.draftId ? () => void startOver() : undefined}
        />
      )}
      {view === 'resume-otp' && (
        <OtpStep
          challenge={challenge}
          onVerify={verifyResume}
          onResend={resendResume}
        />
      )}
      {view === 'verify-email' && (
        <OtpStep
          challenge={challenge}
          onVerify={verify('email')}
          onResend={resend('email')}
        />
      )}
      {view === 'mobile' && draft && (
        <MobileStep draft={draft} onSaved={enter} />
      )}
      {view === 'verify-mobile' && draft && (
        <OtpStep
          challenge={challenge}
          onVerify={verify('phone')}
          onResend={resend('phone')}
          footer={
            <button
              className="text-link wiz-link"
              type="button"
              onClick={() => dispatch({ type: 'go', view: 'mobile' })}
            >
              Use a different number
            </button>
          }
        />
      )}
      {view === 'company' && draft && (
        <CompanyStep draft={draft} onSaved={enter} />
      )}
      {view === 'review' && draft && (
        <ReviewStep
          draft={draft}
          onEdit={() => dispatch({ type: 'go', view: 'company' })}
          onSubmit={async () => {
            beginCriticalOperation();
            try {
              const result = await onboardingApi.submit({
                draftId: draft.draftId,
                approval_flag: approvalFlag,
              });
              if (result.userId && result.deviceEnrollmentToken) {
                void enrollCurrentDevice(
                  result.email,
                  result.userId,
                  result.deviceEnrollmentToken
                );
              }
              await draftStore.clear();
              dispatch({
                type: 'go',
                view: 'submitted',
                draft: { ...draft, reference: result.reference },
              });
            } finally {
              endCriticalOperation();
            }
          }}
        />
      )}
      {view === 'submitted' && (
        <>
          <p className="form-message" role="status">
            Reference number: <strong>{draft?.reference}</strong>. We'll email
            you at {draft?.email} once your establishment is verified.
          </p>
          <button
            className="primary-button"
            type="button"
            onClick={() =>
              onExit(
                'Registration submitted. We will email you once your establishment is verified.'
              )
            }
          >
            Back to login
          </button>
        </>
      )}
    </div>
  );
}
