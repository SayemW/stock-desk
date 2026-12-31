# Checks of the chart's indicators

**This branch is never merged.** The two scripts are for whoever changes `src/shared/more-*.ts` or takes a newer version of `trading-signals`. All prices in them are made up.

**1. Every kind on the real page.** It opens the app in a browser, puts all kinds on the chart and holds what the page says against `test/indicator-numbers.json` (TA-Lib and others) and against `moreLines`.

```
cp indicator-checks/page-check.ts test/page/zz-check.ts
MODE=days node --import ./test/own-data.ts --test test/page/zz-check.ts
rm test/page/zz-check.ts
```

`MODE` is `days`, `past`, `weeks`, `months`, `minutes` or `reload`. The line at the end says how many values were held against what, which kinds weren't seen, and how many are wrong: it should be 0. After a reload only some kinds have a number from elsewhere.

**2. Sudden falls and jumps.** `node indicator-checks/jumps.mjs`, some seconds: 40 made-up stocks that fall by up to 99% or rise a hundredfold in a day. "Not a number or off its scale" should be none. "Beyond all prices" isn't a fault by itself: averages that look ahead (Hull, DEMA, forecast) and bands overshoot after such a day.

**A newer `trading-signals`:** in 8.4.1 ADX counts equal moves for both directions and TRIX divides by the new value, so both are calculated by ourselves. That stays, whatever the new version says, until its values fit `test/indicator-numbers.json`.

**Not there:** the Ichimoku cloud (the chart would have to draw past the last bar), the gator oscillator, historical and Rogers-Satchell volatility.
