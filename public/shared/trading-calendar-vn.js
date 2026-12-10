/* JSON-compatible calendar configuration with a synchronous Node/browser/Worker adapter. */
(function(root){
  'use strict';
  // Evidence and scope: docs/trading-calendar-review.json.
  const config={
    "activeYear":2026,
    "pendingYears":[2027],
    "years":{
      "2026":{
        "version":"vn-cash-2026-reviewed-20261210",
        "reviewedAt":"2026-12-10",
        "from":"2026-01-01",
        "to":"2026-12-31",
        "holidays":["2026-01-01","2026-01-02","2026-02-16","2026-02-17","2026-02-18","2026-02-19","2026-02-20","2026-04-27","2026-04-30","2026-05-01","2026-08-31","2026-09-01","2026-09-02","2026-11-24"],
        "unverifiedDates":[],
        "sources":[
          "https://vsdc.vn/vi/ad/202680",
          "https://vpdt.hnx.vn/vi-vn/chi-tiet-lich-nghi-gd-60023839.html?_page=1",
          "https://hnx.vn/vi-vn/chi-tiet-lich-nghi-gd-60021971.html",
          "https://stoxvn.hnx.vn/vi-vn/chi-tiet-lich-nghi-gd-60023268.html",
          "https://staticfile.hsx.vn/Uploads/UploadDocuments/2426350/20251225_Thong%20bao%20%20ve%20%20viec%20cap%20nhat%20lich%20nghi%20giao%20dich%20Tet%20Duong%20lich%202026%20toan%20thi%20truong.pdf"
        ]
      }
    }
  };
  if(typeof module==='object'&&module.exports)module.exports=config;else root.TrackerVietnamCalendar=config;
})(globalThis);
