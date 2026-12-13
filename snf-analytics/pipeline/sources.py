"""CMS Provider Data Catalog sources used by the pipeline.

Each entry lists the columns the pipeline depends on. If CMS renames or drops
any of them, the schema gate fails and the refresh stops before publishing.
"""

API = "https://data.cms.gov/provider-data/api/1/metastore/schemas/dataset/items/{id}"
CCN = "CMS Certification Number (CCN)"

DATASETS = {
    "provider": {
        "id": "4pq5-n9py",
        "title": "Provider Information",
        "required": [
            CCN, "Provider Name", "Provider Address", "City/Town", "State", "ZIP Code",
            "Telephone Number", "County/Parish", "Urban", "Ownership Type",
            "Number of Certified Beds", "Average Number of Residents per Day",
            "Average Number of Residents per Day Footnote", "Provider Type",
            "Provider Resides in Hospital", "Legal Business Name",
            "Date First Approved to Provide Medicare and Medicaid Services",
            "Chain Name", "Chain ID", "Number of Facilities in Chain",
            "Chain Average Overall 5-star Rating", "Chain Average Health Inspection Rating",
            "Chain Average Staffing Rating", "Chain Average QM Rating",
            "Continuing Care Retirement Community", "Special Focus Status", "Abuse Icon",
            "High Performing Icon", "Most Recent Health Inspection More Than 2 Years Ago",
            "Provider Changed Ownership in Last 12 Months",
            "Automatic Sprinkler Systems in All Required Areas",
            "Overall Rating", "Overall Rating Footnote",
            "Health Inspection Rating", "Health Inspection Rating Footnote",
            "QM Rating", "QM Rating Footnote",
            "Long-Stay QM Rating", "Long-Stay QM Rating Footnote",
            "Short-Stay QM Rating", "Short-Stay QM Rating Footnote",
            "Staffing Rating", "Staffing Rating Footnote", "Reported Staffing Footnote",
            "Reported Nurse Aide Staffing Hours per Resident per Day",
            "Reported LPN Staffing Hours per Resident per Day",
            "Reported RN Staffing Hours per Resident per Day",
            "Reported Licensed Staffing Hours per Resident per Day",
            "Reported Total Nurse Staffing Hours per Resident per Day",
            "Total number of nurse staff hours per resident per day on the weekend",
            "Registered Nurse hours per resident per day on the weekend",
            "Reported Physical Therapist Staffing Hours per Resident Per Day",
            "Total nursing staff turnover", "Total nursing staff turnover footnote",
            "Registered Nurse turnover", "Registered Nurse turnover footnote",
            "Number of administrators who have left the nursing home",
            "Administrator turnover footnote",
            "Nursing Case-Mix Index",
            "Case-Mix Total Nurse Staffing Hours per Resident per Day",
            "Case-Mix RN Staffing Hours per Resident per Day",
            "Adjusted Total Nurse Staffing Hours per Resident per Day",
            "Adjusted RN Staffing Hours per Resident per Day",
            "Rating Cycle 1 Standard Survey Health Date",
            "Rating Cycle 1 Standard Survey Footnote",
            "Rating Cycle 1 Total Number of Health Deficiencies",
            "Rating Cycle 1 Number of Standard Health Deficiencies",
            "Rating Cycle 1 Number of Complaint Health Deficiencies",
            "Rating Cycle 1 Health Deficiency Score",
            "Rating Cycle 1 Number of Health Revisits",
            "Rating Cycle 1 Health Revisit Score",
            "Rating Cycle 1 Total Health Score",
            "Rating Cycle 2 Standard Health Survey Date",
            "Rating Cycle 2 Standard Survey Footnote",
            "Rating Cycle 2/3 Total Number of Health Deficiencies",
            "Rating Cycle 2/3 Number of Complaint Health Deficiencies",
            "Rating Cycle 2/3 Health Deficiency Score",
            "Rating Cycle 2/3 Number of Health Revisits",
            "Rating Cycle 2/3 Health Revisit Score",
            "Rating Cycle 2/3 Total Health Score",
            "Total Weighted Health Survey Score",
            "Number of Citations from Infection Control Inspections",
            "Number of Fines", "Total Amount of Fines in Dollars",
            "Number of Payment Denials", "Total Number of Penalties",
            "Latitude", "Longitude", "Processing Date",
        ],
    },
    "health_def": {
        "id": "r5ix-sfxw",
        "title": "Health Deficiencies",
        "required": [
            CCN, "Survey Date", "Survey Footnote", "Deficiency Prefix", "Deficiency Category",
            "Deficiency Tag Number", "Deficiency Description", "Scope Severity Code",
            "Deficiency Corrected", "Correction Date", "Inspection Cycle",
            "Standard Deficiency", "Complaint Deficiency",
            "Infection Control Inspection Deficiency", "Citation under IDR",
            "Citation under IIDR", "Processing Date",
        ],
    },
    "fire_def": {
        "id": "ifjz-ge4w",
        "title": "Fire Safety Deficiencies",
        "required": [
            CCN, "Survey Date", "Deficiency Prefix", "Deficiency Category",
            "Deficiency Tag Number", "Deficiency Description", "Scope Severity Code",
            "Deficiency Corrected", "Correction Date", "Inspection Cycle",
            "Standard Deficiency", "Complaint Deficiency", "Processing Date",
        ],
    },
    "qm_mds": {
        "id": "djen-97ju",
        "title": "MDS Quality Measures",
        "required": [
            CCN, "Measure Code", "Measure Description", "Resident type",
            "Q1 Measure Score", "Q2 Measure Score", "Q3 Measure Score", "Q4 Measure Score",
            "Four Quarter Average Score", "Footnote for Four Quarter Average Score",
            "Used in Quality Measure Five Star Rating", "Measure Period", "Processing Date",
        ],
    },
    "qm_claims": {
        "id": "ijh5-nb2v",
        "title": "Medicare Claims Quality Measures",
        "required": [
            CCN, "Measure Code", "Measure Description", "Resident type", "Adjusted Score",
            "Observed Score", "Expected Score", "Footnote for Score",
            "Used in Quality Measure Five Star Rating", "Measure Period", "Processing Date",
        ],
    },
    "ownership": {
        "id": "y2hd-n93e",
        "title": "Ownership",
        "required": [
            CCN, "Role played by Owner or Manager in Facility", "Owner Type", "Owner Name",
            "Ownership Percentage", "Association Date", "Processing Date",
        ],
    },
    "penalties": {
        "id": "g6vv-u9sr",
        "title": "Penalties",
        "required": [
            CCN, "Penalty Date", "Penalty Type", "Fine Amount",
            "Payment Denial Start Date", "Payment Denial Length in Days", "Processing Date",
        ],
    },
    "averages": {
        "id": "xcdc-v8bm",
        "title": "State US Averages",
        "required": ["State or Nation", "Overall Rating", "Processing Date"],
    },
    "survey_dates": {
        "id": "svdt-c123",
        "title": "Inspection Dates",
        "required": [CCN, "Survey Date", "Type of Survey", "Survey Cycle", "Processing Date"],
    },
    "cutpoints": {
        "id": "hicp-9999",
        "title": "State-Level Health Inspection Cut Points",
        "required": ["State", "5 Stars", "4 Stars", "3 Stars", "2 Stars", "1 Star"],
    },
    "intervals": {
        "id": "qmdc-9999",
        "title": "Nursing Home Data Collection Intervals",
        "required": ["Measure Code", "Data Collection Period From Date", "Data Collection Period Through Date"],
    },
}

# Supplementary sources. These are located by title because CMS issues a new
# dataset for each period. If one is missing or its layout changes, the
# section that depends on it is left out and the Data status page says so;
# the core refresh is not blocked.
CATALOG = "https://data.cms.gov/provider-data/api/1/metastore/schemas/dataset/items"
VBP_TITLE = r"^FY (\d{4}) SNF VBP Facility-Level Dataset$"
DATA_JSON = "https://data.cms.gov/data.json"
PBJ_TITLE = "Payroll Based Journal Daily Nurse Staffing"
CHOW_TITLE = r"^Skilled Nursing Facility Change of Ownership : (\d{4}-\d{2}-\d{2})$"
ENROLL_TITLE = r"^Skilled Nursing Facility Enrollments : (\d{4}-\d{2}-\d{2})$"

# Footnote codes, verbatim from the CMS Nursing Home Data Dictionary (Table 15,
# October 2026 edition). Unknown codes are shown as "Footnote <code>".
FOOTNOTES = {
    "1": "Newly certified nursing home with less than 12-15 months of data available or the nursing opened less than 6 months ago, and there were no data to submit or claims for this measure.",
    "2": "Not enough data available to calculate a star rating.",
    "6": "This facility submitted data that did not meet the criteria required to calculate a staffing measure.",
    "7": "CMS determined that the percentage was not accurate, or data suppressed by CMS for one or more quarters.",
    "9": "The number of residents or resident stays is too small to report. Call the facility to discuss this quality measure.",
    "10": "The data for this measure is missing or was not submitted. Call the facility to discuss this quality measure.",
    "13": "Results are based on a shorter time period than required.",
    "14": "This nursing home is not required to submit data for the Skilled Nursing Facility Quality Reporting Program.",
    "18": "This facility is not rated due to a history of serious quality issues and is included in the special focus facility program.",
    "20": "The accuracy of the data for this rating could not be validated by CMS.",
    "21": "The accuracy of the data for this measure could not be validated by CMS.",
    "22": "The street address for this facility could not be matched to latitude/longitude coordinates. Therefore, the latitude/longitude coordinates are based on the facility's zip code.",
    "23": "This facility did not submit staffing data.",
    "24": "This facility reported a high number of days without a registered nurse onsite.",
    "25": "The accuracy of the staffing data for this measure could not be validated by CMS.",
    "26": "This facility did not submit staffing data or submitted staffing data that is considered to be invalid for the purpose of calculating turnover. This measure will receive the minimum points for calculating the overall staffing score and rating.",
    "27": "This facility submitted staffing data that did not meet the criteria required to calculate a turnover measure. This measure will be excluded from the staffing rating and the staffing score will be rescaled.",
    "28": "This is an annual measure. Data for individual quarters is not available.",
    "29": "This was a Risk-Based Survey. Unlike a standard inspection, a Risk-Based inspection involves a shorter visit with a smaller inspection team and is only given to higher performing facilities.",
}
