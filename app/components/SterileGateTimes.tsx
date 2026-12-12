import {formatBusinessTime} from '../lib/locale-format.mjs';
import {displayDigits} from '../lib/display-format.mjs';

type GateRow = {
  dispatchTime?: string | null;
  actualExitAt?: string | null;
  gatePermitNo?: string | null;
  gateActorName?: string | null;
};

export function SterileGateTimes({row, className}: {row:GateRow; className:string}) {
  if (row.dispatchTime == null && !row.actualExitAt) return null;
  return <>
    <small className={className}>ساعت حوالهٔ استریل <bdi dir="ltr">{formatBusinessTime(row.dispatchTime)}</bdi></small>
    {row.actualExitAt && <small className={className}>
      عبور واقعی <bdi dir="ltr">{displayDigits(row.actualExitAt)}</bdi>
      {row.gatePermitNo && <> · مجوز <bdi dir="ltr">{row.gatePermitNo}</bdi></>}
      {row.gateActorName && <> · {row.gateActorName}</>}
    </small>}
  </>;
}
