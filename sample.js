// Made-up records for the "Try it with sample data" button. None of these
// companies, account owners or street addresses exist. The .example domains and 555-01xx numbers are reserved for
// examples and can never belong to anyone. The last two records are two
// different companies in one building: they share an address and nothing else.
// The sample comes with a lead list to match against it and an earlier export
// of the same accounts to compare it with.
(function (root) {
  "use strict";

  root.DedupeSample = {
    name: "sample-accounts.csv",
    text: [
      "Account ID,Account Name,Website,Phone,Billing Email,Billing Street,City,Postal Code,Created Date,Account Owner",
      "A-1001,Harbor & Pine Logistics,https://www.harborpine.example,(555) 010-0101,billing@harborpine.example,410 Harbor Street,Tampa,33602,2020-06-12,Dana Whitlock",
      "A-1002,Northgate Dental Supply,northgatedental.example,555-010-0102,ap@northgatedental.example,18 Northgate Avenue,Denver,80203,2021-11-23,Priya Venkat",
      'A-1003,"Harbor and Pine Logistics, Inc.",harborpine.example/contact,555.010.0101,,410 Harbor St,Tampa,33602,2022-04-06,Dana Whitlock',
      "A-1004,Brightwell Analytics,www.brightwell.example,555-010-0104,finance@brightwell.example,88 Canal Road,Austin,78701,2023-09-17,Marcus Oyelaran",
      "A-1005,Copperline Roofing LLC,copperline.example,555-010-0105,office@copperline.example,73 Quarry Drive,Boise,83702,2024-02-28,",
      "A-1006,Quill & Ledger Accounting,quillledger.example,555-010-0106,hello@quillledger.example,5 Alder Court,Portland,97205,2019-07-11,Marcus Oyelaran",
      "A-1007,BRIGHTWELL ANALYTICS CORP,http://brightwell.example/about,,Finance@Brightwell.example,88 Canal Rd,Austin,78701,2020-12-22,Dana Whitlock",
      "A-1008,Summit Row Coffee Co.,summitrow.example,555-010-0108,orders@summitrow.example,301 Pike Lane,Seattle,98101,2021-05-05,Priya Venkat",
      "A-1009,Tidewater Marine Parts,tidewatermarine.example,555-010-0109,parts@tidewatermarine.example,12 Dock Street,Norfolk,23510,2022-10-16,Marcus Oyelaran",
      "A-1010,Copperline Roofing,,+1 555 010 0105,,,Boise,,2023-03-27,Dana Whitlock",
      "A-1011,Lanternfish Media,lanternfish.example,555-010-0111,team@lanternfish.example,900 Lakeview Place,Chicago,60601,2024-08-10,",
      "A-1012,Old Mill Bakery,oldmillbakery.example,555-010-0112,hi@oldmillbakery.example,27 Mill Road,Madison,53703,2019-01-21,Priya Venkat",
      "A-1013,The Summit Row Coffee Company,,,orders@summitrow.example,,Seattle,,2020-06-04,Dana Whitlock",
      "A-1014,Redfern Property Group,redfern.example,555-010-0114,leasing@redfern.example,640 Saguaro Avenue,Phoenix,85012,2021-11-15,Marcus Oyelaran",
      "A-1015,Quill and Ledger Accounting,www.quillledger.example,555-010-0199,,5 Alder Ct,Portland,97205,2022-04-26,Marcus Oyelaran",
      "A-1016,Vireo Health Partners,vireohealth.example,555-010-0116,info@vireohealth.example,233 Oakmont Boulevard,Raleigh,27601,2023-09-09,Marcus Oyelaran",
      "A-1017,Tidewater Marine,,555-010-0170,,4 Shore Drive,Virginia Beach,23451,2024-02-20,Tomas Ashgrove",
      "A-1018,Halcyon Freight,halcyonfreight.example,555-010-0118,dispatch@halcyonfreight.example,77 Depot Street,Memphis,38103,2019-07-03,Priya Venkat",
      "A-1019,Lantern Fish Media,lanternfish.example,,,,Chicago,,2020-12-14,Dana Whitlock",
      "A-1020,Pikes Ridge Outfitters,pikesridge.example,555-010-0120,shop@pikesridge.example,8 Summit Trail,Colorado Springs,80903,2021-05-25,Marcus Oyelaran",
      "A-1021,Redfern Property Group,redfern-homes.example,555-010-0121,sales@redfern-homes.example,15 Mesa Street,Tucson,85701,2022-10-08,Priya Venkat",
      "A-1022,Marlowe Street Print,marlowestreet.example,555-010-0122,jobs@marlowestreet.example,51 Marlowe Street,Columbus,43215,2023-03-19,Tomas Ashgrove",
      "A-1023,N/A,,000-000-0000,,,,,2024-08-02,",
      "A-1024,Unknown,n/a,,,,,,2019-01-13,",
      "A-1025,Halcyon Frieght,,,,,Memphis,,2024-02-09,Dana Whitlock",
      'A-1026,Juniper Gate Staffing,junipergate.example,555-010-0126,hello@junipergate.example,"220 Foundry Lane, Suite 5",Boise,83702,2023-06-14,Tomas Ashgrove',
      "A-1027,Orchard Quay Software,orchardquay.example,555-010-0127,team@orchardquay.example,220 Foundry Ln #5,Boise,83702,2024-05-30,Priya Venkat",
    ].join("\n"),
    // A made-up export of the same accounts, taken earlier. It has none of the
    // six records created in 2024, and two records that have been merged away
    // since: A-0998 into A-1012 and A-0999 into A-1008.
    earlier: {
      name: "sample-accounts-last-year.csv",
      text: [
        "Account ID,Account Name,Website,Phone,Billing Email,Billing Street,City,Postal Code,Created Date,Account Owner",
        "A-0998,Old Mill Bakery Inc.,www.oldmillbakery.example,(555) 010-0112,,27 Mill Rd,Madison,53703,2018-03-09,Tomas Ashgrove",
        "A-0999,Summit Row Coffee,summitrow.example,,orders@summitrow.example,,Seattle,,2018-10-30,Priya Venkat",
        "A-1001,Harbor & Pine Logistics,https://www.harborpine.example,(555) 010-0101,billing@harborpine.example,410 Harbor Street,Tampa,33602,2020-06-12,Dana Whitlock",
        "A-1002,Northgate Dental Supply,northgatedental.example,555-010-0102,ap@northgatedental.example,18 Northgate Avenue,Denver,80203,2021-11-23,Priya Venkat",
        'A-1003,"Harbor and Pine Logistics, Inc.",harborpine.example/contact,555.010.0101,,410 Harbor St,Tampa,33602,2022-04-06,Dana Whitlock',
        "A-1004,Brightwell Analytics,www.brightwell.example,555-010-0104,finance@brightwell.example,88 Canal Road,Austin,78701,2023-09-17,Marcus Oyelaran",
        "A-1006,Quill & Ledger Accounting,quillledger.example,555-010-0106,hello@quillledger.example,5 Alder Court,Portland,97205,2019-07-11,Marcus Oyelaran",
        "A-1007,BRIGHTWELL ANALYTICS CORP,http://brightwell.example/about,,Finance@Brightwell.example,88 Canal Rd,Austin,78701,2020-12-22,Dana Whitlock",
        "A-1008,Summit Row Coffee Co.,summitrow.example,555-010-0108,orders@summitrow.example,301 Pike Lane,Seattle,98101,2021-05-05,Priya Venkat",
        "A-1009,Tidewater Marine Parts,tidewatermarine.example,555-010-0109,parts@tidewatermarine.example,12 Dock Street,Norfolk,23510,2022-10-16,Marcus Oyelaran",
        "A-1010,Copperline Roofing,,+1 555 010 0105,,,Boise,,2023-03-27,Dana Whitlock",
        "A-1012,Old Mill Bakery,oldmillbakery.example,555-010-0112,hi@oldmillbakery.example,27 Mill Road,Madison,53703,2019-01-21,Priya Venkat",
        "A-1013,The Summit Row Coffee Company,,,orders@summitrow.example,,Seattle,,2020-06-04,Dana Whitlock",
        "A-1014,Redfern Property Group,redfern.example,555-010-0114,leasing@redfern.example,640 Saguaro Avenue,Phoenix,85012,2021-11-15,Marcus Oyelaran",
        "A-1015,Quill and Ledger Accounting,www.quillledger.example,555-010-0199,,5 Alder Ct,Portland,97205,2022-04-26,Marcus Oyelaran",
        "A-1016,Vireo Health Partners,vireohealth.example,555-010-0116,info@vireohealth.example,233 Oakmont Boulevard,Raleigh,27601,2023-09-09,Marcus Oyelaran",
        "A-1018,Halcyon Freight,halcyonfreight.example,555-010-0118,dispatch@halcyonfreight.example,77 Depot Street,Memphis,38103,2019-07-03,Priya Venkat",
        "A-1019,Lantern Fish Media,lanternfish.example,,,,Chicago,,2020-12-14,Dana Whitlock",
        "A-1020,Pikes Ridge Outfitters,pikesridge.example,555-010-0120,shop@pikesridge.example,8 Summit Trail,Colorado Springs,80903,2021-05-25,Marcus Oyelaran",
        "A-1021,Redfern Property Group,redfern-homes.example,555-010-0121,sales@redfern-homes.example,15 Mesa Street,Tucson,85701,2022-10-08,Priya Venkat",
        "A-1022,Marlowe Street Print,marlowestreet.example,555-010-0122,jobs@marlowestreet.example,51 Marlowe Street,Columbus,43215,2023-03-19,Tomas Ashgrove",
        "A-1024,Unknown,n/a,,,,,,2019-01-13,",
        'A-1026,Juniper Gate Staffing,junipergate.example,555-010-0126,hello@junipergate.example,"220 Foundry Lane, Suite 5",Boise,83702,2023-06-14,Tomas Ashgrove',
      ].join("\n"),
    },
    // A made-up lead list to check against the records above.
    incoming: {
      name: "sample-new-leads.csv",
      text: [
        "Company,Website,Work Email,Phone,Source",
        "Harbor and Pine Logistics Inc,,,,Trade show",
        "Northgate Dental,www.northgatedental.example,,,Webinar",
        "Pine Harbor Group,,billing@harborpine.example,,Trade show",
        "Kestrel Yard Supply,kestrelyard.example,hello@kestrelyard.example,555-010-0171,Webinar",
        "Mossbank Studio,mossbank.example,,555-010-0172,Referral",
        "Unknown,,,555.010.0102,List purchase",
        "Tallow & Reed Coffee,tallowreed.example,team@tallowreed.example,,Webinar",
        "Fernhollow Labs,,sam@fernhollow.example,,Trade show",
      ].join("\n"),
    },
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
