# Realtime Lifecycle Notes

이 문서는 OpenAI Realtime WebRTC spike에서 관찰한 이벤트 흐름을 우리 애플리케이션의 UI/저장 관점 상태로 정리한다.

중요한 구분:

- OpenAI가 공식적으로 제공하는 것은 Realtime server/client event와 일부 payload status다.
- 이 문서의 `Connecting`, `Listening`, `UserSpeaking` 같은 상태는 OpenAI 공식 상태 enum이 아니라, 이벤트 스트림을 해석해 만든 애플리케이션 파생 상태다.
- 구현에서는 OpenAI event name과 payload를 source of truth로 두고, UI 상태와 저장 상태는 그 위에서 계산한다.

근거 문서:

- [Managing conversations](../references/openai/realtime-and-audio/realtime-conversations.md)
- [Realtime costs](../references/openai/realtime-and-audio/realtime-costs.md)
- [Realtime overview](../references/openai/realtime-and-audio/realtime.md)

## Concept Model

OpenAI Realtime speech-to-speech session은 크게 세 계층으로 이해한다.

| 계층 | 의미 | 주요 이벤트 |
| --- | --- | --- |
| Session | 연결과 설정 단위. 모델, voice, VAD, audio format을 포함한다. | `session.created`, `session.updated` |
| Conversation | user input item과 assistant output item이 쌓이는 대화 상태다. | `conversation.item.added`, `conversation.item.done`, `conversation.item.truncated` |
| Response | 모델이 한 턴에 생성하는 출력 단위다. audio/text transcript와 usage 후보를 포함한다. | `response.created`, `response.output_*`, `response.done` |

## Derived State Diagram

```mermaid
stateDiagram-v2
  [*] --> Connecting
  Connecting --> SessionReady: session.created

  SessionReady --> Listening: mic track active
  Listening --> UserSpeaking: input_audio_buffer.speech_started
  UserSpeaking --> UserTurnCommitted: speech_stopped + committed

  UserTurnCommitted --> UserItemStored: conversation.item.added/done
  UserItemStored --> Responding: response.created

  Responding --> StreamingOutput: response.output_* delta
  StreamingOutput --> ResponseComplete: response.done

  ResponseComplete --> Listening: wait for next turn
  StreamingOutput --> UserSpeaking: user interrupts / barge-in
```

## WebRTC VAD Flow

현재 spike는 VAD enabled + automatic response 흐름이다. WebRTC에서는 브라우저가 microphone media track을 peer connection에 붙이면, 별도의 audio append client event 없이 사용자가 말할 수 있다.

```mermaid
sequenceDiagram
  participant Client as Browser Client
  participant RTC as WebRTC Media/DataChannel
  participant API as OpenAI Realtime
  participant Conv as Conversation State

  Client->>API: Connect via WebRTC
  API-->>Client: session.created

  Client->>RTC: local microphone audio track
  RTC->>API: streaming user audio

  API-->>Client: input_audio_buffer.speech_started
  API-->>Client: input_audio_buffer.speech_stopped
  API-->>Client: input_audio_buffer.committed

  API->>Conv: add user audio item
  API-->>Client: conversation.item.added
  API-->>Client: conversation.item.done

  API->>API: create response automatically by VAD
  API-->>Client: response.created
  API->>Conv: add assistant output item
  API-->>Client: response.output_item.added
  API-->>Client: response.content_part.added

  par Assistant audio playback
    API-->>Client: response.output_audio.delta*
    API-->>Client: response.output_audio.done
  and Assistant transcript
    API-->>Client: response.output_audio_transcript.delta*
    API-->>Client: response.output_audio_transcript.done
  and User input transcription
    API-->>Client: conversation.item.input_audio_transcription.delta*
    API-->>Client: conversation.item.input_audio_transcription.completed
  end

  API-->>Client: response.content_part.done
  API-->>Client: response.output_item.done
  API-->>Client: response.done + usage
  API-->>Client: rate_limits.updated
```

## Derived State Mapping

| App derived state | Triggering OpenAI event or local condition | Meaning for UI | Persistence hint |
| --- | --- | --- | --- |
| `connecting` | local WebRTC/client secret setup started | 연결 중 | 저장하지 않음 |
| `session_ready` | `session.created` | Realtime session is ready | session/call metadata candidate |
| `listening` | local mic track is active and no active user/model speech | 사용자가 말할 수 있음 | 저장하지 않음 |
| `user_speaking` | `input_audio_buffer.speech_started` | 사용자 발화 중 | turn start timestamp candidate |
| `user_turn_committed` | `input_audio_buffer.speech_stopped` + `input_audio_buffer.committed` | 사용자 발화가 서버 입력 item으로 확정됨 | input item id candidate |
| `user_item_stored` | `conversation.item.added` / `conversation.item.done` for user item | conversation에 사용자 item이 반영됨 | durable message boundary 후보 |
| `responding` | `response.created` | assistant 응답 생성 중 | response id/status candidate |
| `assistant_speaking` | `response.output_audio_transcript.delta` or `output_audio_buffer.started` | assistant 발화/재생 중 | delta는 UI 전용 |
| `response_done` | `response.done` | 한 assistant response 완료 | usage와 output 구조 저장 후보 |
| `interrupted` | `input_audio_buffer.speech_started` during output, often followed by `output_audio_buffer.cleared` / `conversation.item.truncated` | 사용자가 assistant 발화를 끊음 | truncation reconciliation 필요 |
| `error` | `error` | Realtime error | raw event 저장 후보 |

현재 spike helper의 `RealtimeTurnState`는 더 작은 집합이다.

| Current helper state | Derived state subset |
| --- | --- |
| `idle` | `session_ready`, `listening`, or post-`speech_stopped` waiting |
| `user_speaking` | `user_speaking` |
| `assistant_speaking` | `assistant_speaking`, partial `responding` |
| `response_done` | `response_done` |
| `error` | `error` |

## OpenAI Event Summary

| Event | Direction | Stage | How we use it |
| --- | --- | --- | --- |
| `session.created` | server -> client | Session initialization | Session readiness and effective config 확인 |
| `session.updated` | server -> client | Session configuration | Runtime config update 확인 |
| `input_audio_buffer.speech_started` | server -> client | User audio input | 사용자 발화 시작, turn indicator |
| `input_audio_buffer.speech_stopped` | server -> client | User audio input | 사용자 발화 종료, VAD boundary |
| `input_audio_buffer.committed` | server -> client | User audio input | audio buffer가 conversation input으로 commit됨 |
| `conversation.item.added` | server -> client | Conversation | user/assistant item이 conversation에 추가됨 |
| `conversation.item.done` | server -> client | Conversation | item 생성이 완료됨 |
| `conversation.item.truncated` | server -> client | Interruption | assistant audio 일부가 미재생/중단되어 conversation이 조정됨 |
| `conversation.item.input_audio_transcription.delta` | server -> client | User transcription | 사용자 transcript 실시간 표시 후보 |
| `conversation.item.input_audio_transcription.completed` | server -> client | User transcription | 사용자 최종 transcript와 input transcription usage 저장 후보 |
| `response.created` | server -> client | Response | assistant response 시작 |
| `response.output_item.added` | server -> client | Response output | assistant output item 생성 시작 |
| `response.content_part.added` | server -> client | Response output | content part 생성 시작 |
| `response.output_audio.delta` | server -> client | Response audio | raw audio chunk. WebRTC 브라우저 flow에서는 remote media stream이 주 오디오 경로라 보통 직접 저장하지 않음 |
| `response.output_audio.done` | server -> client | Response audio | assistant audio stream 완료 |
| `response.output_audio_transcript.delta` | server -> client | Assistant transcript | assistant transcript 실시간 표시 |
| `response.output_audio_transcript.done` | server -> client | Assistant transcript | assistant 최종 transcript 저장 후보 |
| `response.output_text.delta` | server -> client | Text output | text modality 사용 시 실시간 표시 |
| `response.output_text.done` | server -> client | Text output | text modality 사용 시 최종 text 저장 후보 |
| `response.content_part.done` | server -> client | Response output | content part 완료 |
| `response.output_item.done` | server -> client | Response output | output item 완료 |
| `response.done` | server -> client | Response | response status, output 구조, usage 저장 후보 |
| `rate_limits.updated` | server -> client | Limits | 관찰/디버깅용 rate limit snapshot |
| `error` | server -> client | Error | 실패 원인과 client event correlation 확인 |

## Persistence Boundary

초기 저장 모델에서는 다음 경계를 우선 후보로 둔다.

| Data | Preferred event |
| --- | --- |
| User final transcript | `conversation.item.input_audio_transcription.completed` |
| Assistant final transcript | `response.output_audio_transcript.done` or `response.done.response.output` |
| Response usage | `response.done.response.usage` |
| Input transcription usage | `conversation.item.input_audio_transcription.completed.usage` |
| Debug/reconciliation raw event | provider `event_id`가 있는 server event |
| Barge-in/truncation signal | `conversation.item.truncated`, `output_audio_buffer.cleared`, interrupted `response` events |

Delta events are for live UI. Durable conversation text should prefer final/done events unless a future product requirement needs replay-level fidelity.
