// Made-up records for the "Try it with sample data" button. None of these
// companies or account owners exist. The .example domains and 555-01xx numbers are reserved for
// examples and can never belong to anyone.
(function (root) {
  "use strict";

  root.DedupeSample = {
    name: "sample-accounts.csv",
    text: [
      "Account ID,Account Name,Website,Phone,Billing Email,City,Created Date,Account Owner",
      "A-1001,Harbor & Pine Logistics,https://www.harborpine.example,(555) 010-0101,billing@harborpine.example,Tampa,2020-06-12,Dana Whitlock",
      "A-1002,Northgate Dental Supply,northgatedental.example,555-010-0102,ap@northgatedental.example,Denver,2021-11-23,Priya Venkat",
      'A-1003,"Harbor and Pine Logistics, Inc.",harborpine.example/contact,555.010.0101,,Tampa,2022-04-06,Dana Whitlock',
      "A-1004,Brightwell Analytics,www.brightwell.example,555-010-0104,finance@brightwell.example,Austin,2023-09-17,Marcus Oyelaran",
      "A-1005,Copperline Roofing LLC,copperline.example,555-010-0105,office@copperline.example,Boise,2024-02-28,",
      "A-1006,Quill & Ledger Accounting,quillledger.example,555-010-0106,hello@quillledger.example,Portland,2019-07-11,Marcus Oyelaran",
      "A-1007,BRIGHTWELL ANALYTICS CORP,http://brightwell.example/about,,Finance@Brightwell.example,Austin,2020-12-22,Dana Whitlock",
      "A-1008,Summit Row Coffee Co.,summitrow.example,555-010-0108,orders@summitrow.example,Seattle,2021-05-05,Priya Venkat",
      "A-1009,Tidewater Marine Parts,tidewatermarine.example,555-010-0109,parts@tidewatermarine.example,Norfolk,2022-10-16,Marcus Oyelaran",
      "A-1010,Copperline Roofing,,+1 555 010 0105,,Boise,2023-03-27,Dana Whitlock",
      "A-1011,Lanternfish Media,lanternfish.example,555-010-0111,team@lanternfish.example,Chicago,2024-08-10,",
      "A-1012,Old Mill Bakery,oldmillbakery.example,555-010-0112,hi@oldmillbakery.example,Madison,2019-01-21,Priya Venkat",
      "A-1013,The Summit Row Coffee Company,,,orders@summitrow.example,Seattle,2020-06-04,Dana Whitlock",
      "A-1014,Redfern Property Group,redfern.example,555-010-0114,leasing@redfern.example,Phoenix,2021-11-15,Marcus Oyelaran",
      "A-1015,Quill and Ledger Accounting,www.quillledger.example,555-010-0199,,Portland,2022-04-26,Marcus Oyelaran",
      "A-1016,Vireo Health Partners,vireohealth.example,555-010-0116,info@vireohealth.example,Raleigh,2023-09-09,Marcus Oyelaran",
      "A-1017,Tidewater Marine,,555-010-0170,,Virginia Beach,2024-02-20,Tomas Ashgrove",
      "A-1018,Halcyon Freight,halcyonfreight.example,555-010-0118,dispatch@halcyonfreight.example,Memphis,2019-07-03,Priya Venkat",
      "A-1019,Lantern Fish Media,lanternfish.example,,,Chicago,2020-12-14,Dana Whitlock",
      "A-1020,Pikes Ridge Outfitters,pikesridge.example,555-010-0120,shop@pikesridge.example,Colorado Springs,2021-05-25,Marcus Oyelaran",
      "A-1021,Redfern Property Group,redfern-homes.example,555-010-0121,sales@redfern-homes.example,Tucson,2022-10-08,Priya Venkat",
      "A-1022,Marlowe Street Print,marlowestreet.example,555-010-0122,jobs@marlowestreet.example,Columbus,2023-03-19,Tomas Ashgrove",
      "A-1023,N/A,,000-000-0000,,,2024-08-02,",
      "A-1024,Unknown,n/a,,,,2019-01-13,",
      "A-1025,Halcyon Frieght,,,,Memphis,2024-02-09,Dana Whitlock",
    ].join("\n"),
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
