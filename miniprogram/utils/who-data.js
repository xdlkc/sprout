// WHO Child Growth Standards. Rows are completed months 0–12; columns P3, P50, P97.
// https://cdn.who.int/media/docs/default-source/child-growth/child-growth-standards/indicators/weight-for-age/sft-wfa-girls-p-0-5.pdf
// https://cdn.who.int/media/docs/default-source/child-growth/child-growth-standards/indicators/weight-for-age/sft-wfa-boys-p-0-5.pdf
// https://cdn.who.int/media/docs/default-source/child-growth/child-growth-standards/indicators/length-height-for-age/sft_lhfa_girls_p_0_2.pdf
// https://cdn.who.int/media/docs/default-source/child-growth/child-growth-standards/indicators/length-height-for-age/sft_lhfa_boys_p_0_2.pdf
// https://cdn.who.int/media/docs/default-source/child-growth/child-growth-standards/indicators/head-circumference-for-age/sft_hcfa_girls_p_0_5.pdf
// https://cdn.who.int/media/docs/default-source/child-growth/child-growth-standards/indicators/head-circumference-for-age/sft_hcfa_boys_p_0_5.pdf
module.exports = {
  weight: {
    girls: [
      [2.4, 3.2, 4.2],
      [3.2, 4.2, 5.4],
      [4, 5.1, 6.5],
      [4.6, 5.8, 7.4],
      [5.1, 6.4, 8.1],
      [5.5, 6.9, 8.7],
      [5.8, 7.3, 9.2],
      [6.1, 7.6, 9.6],
      [6.3, 7.9, 10],
      [6.6, 8.2, 10.4],
      [6.8, 8.5, 10.7],
      [7, 8.7, 11],
      [7.1, 8.9, 11.3]
    ],
    boys: [
      [2.5, 3.3, 4.3],
      [3.4, 4.5, 5.7],
      [4.4, 5.6, 7],
      [5.1, 6.4, 7.9],
      [5.6, 7, 8.6],
      [6.1, 7.5, 9.2],
      [6.4, 7.9, 9.7],
      [6.7, 8.3, 10.2],
      [7, 8.6, 10.5],
      [7.2, 8.9, 10.9],
      [7.5, 9.2, 11.2],
      [7.7, 9.4, 11.5],
      [7.8, 9.6, 11.8]
    ]
  },
  length: {
    girls: [
      [45.6, 49.1, 52.7],
      [50, 53.7, 57.4],
      [53.2, 57.1, 60.9],
      [55.8, 59.8, 63.8],
      [58, 62.1, 66.2],
      [59.9, 64, 68.2],
      [61.5, 65.7, 70],
      [62.9, 67.3, 71.6],
      [64.3, 68.7, 73.2],
      [65.6, 70.1, 74.7],
      [66.8, 71.5, 76.1],
      [68, 72.8, 77.5],
      [69.2, 74, 78.9]
    ],
    boys: [
      [46.3, 49.9, 53.4],
      [51.1, 54.7, 58.4],
      [54.7, 58.4, 62.2],
      [57.6, 61.4, 65.3],
      [60, 63.9, 67.8],
      [61.9, 65.9, 69.9],
      [63.6, 67.6, 71.6],
      [65.1, 69.2, 73.2],
      [66.5, 70.6, 74.7],
      [67.7, 72, 76.2],
      [69, 73.3, 77.6],
      [70.2, 74.5, 78.9],
      [71.3, 75.7, 80.2]
    ]
  },
  head: {
    girls: [
      [31.7, 33.9, 36.1],
      [34.3, 36.5, 38.8],
      [36, 38.3, 40.5],
      [37.2, 39.5, 41.9],
      [38.2, 40.6, 43],
      [39, 41.5, 43.9],
      [39.7, 42.2, 44.6],
      [40.4, 42.8, 45.3],
      [40.9, 43.4, 45.9],
      [41.3, 43.8, 46.3],
      [41.7, 44.2, 46.8],
      [42, 44.6, 47.1],
      [42.3, 44.9, 47.5]
    ],
    boys: [
      [32.1, 34.5, 36.9],
      [35.1, 37.3, 39.5],
      [36.9, 39.1, 41.3],
      [38.3, 40.5, 42.7],
      [39.4, 41.6, 43.9],
      [40.3, 42.6, 44.8],
      [41, 43.3, 45.6],
      [41.7, 44, 46.3],
      [42.2, 44.5, 46.9],
      [42.6, 45, 47.4],
      [43, 45.4, 47.8],
      [43.4, 45.8, 48.2],
      [43.6, 46.1, 48.5]
    ]
  }
}
