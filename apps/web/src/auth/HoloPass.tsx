const barcode = [3, 1, 2, 4, 1, 1, 3, 2, 1, 4, 2, 1, 3, 1, 2, 1, 4, 1, 2, 3, 1, 1, 2, 4, 1, 3, 2, 1, 2, 3, 1, 4, 1, 2]

export function HoloPass({ admin }: { admin: boolean }) {
  return (
    <div className="eventora-pass-stage" aria-hidden="true">
      <div className="eventora-pass">
        <div className="eventora-pass-lines" />
        <div className="eventora-pass-shine" />
        <div className="eventora-pass-face">
          <div className="eventora-pass-serial"><span>HOLO PASS</span><span>№ {admin ? '0002' : '0001'}</span></div>
          <div className="eventora-pass-title">{admin ? 'All' : 'Doors'}<br />{admin ? 'access.' : 'open.'}</div>
          <div className="eventora-pass-meta">
            <div>SEASON<strong>2027</strong></div>
            <div>ACCESS<strong>{admin ? 'Admin Portal' : 'All events'}</strong></div>
          </div>
        </div>
        <div className="eventora-pass-stub">
          {barcode.map((width, index) => <span key={index} style={{ width: width / 3.4 + '%' }} />)}
        </div>
      </div>
    </div>
  )
}
